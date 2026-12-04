use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::RwLock;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::config::schema::IntegrationsSection;
use crate::domain::enums::IssueTrackerKind;
use crate::domain::errors::DomainError;
use crate::domain::models::{IssueFilter, TrackerConfigInput, TrackerConfigView, TrackerIssue};
use crate::domain::ports::issue_tracker::IssueTrackerProvider;

const MAX_ISSUES_FETCH: usize = 30;
const ASSIGNEE_CURRENT_USER: &str = "me";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct StoredProjectTracker {
    tracker_kind: IssueTrackerKind,
    base_url: String,
    project_key: String,
    email: String,
    api_token: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct StoredTrackerMap {
    projects: HashMap<String, StoredProjectTracker>,
}

/// Per-project `IssueTrackerProvider` supporting Jira Cloud (Basic Auth),
/// Jira Server/Data Center (Bearer PAT), and Linear (Personal API Key) via `curl`.
pub struct ConfiguredIssueTrackerProvider {
    fallback_config: IntegrationsSection,
    projects: RwLock<HashMap<String, StoredProjectTracker>>,
    filter_options_cache: RwLock<HashMap<String, (Vec<String>, Vec<String>)>>,
    credentials_path: Option<PathBuf>,
}

impl ConfiguredIssueTrackerProvider {
    /// Creates a new per-project `ConfiguredIssueTrackerProvider`.
    ///
    /// # Args
    /// * `fallback_config` - Default integrations section from `config.yaml`.
    /// * `credentials_path` - Optional user-private JSON file storing per-project PAT configs.
    ///
    /// # Returns
    /// Initialized provider.
    pub fn new(fallback_config: IntegrationsSection, credentials_path: Option<PathBuf>) -> Self {
        let mut projects = HashMap::new();
        if let Some(ref path) = credentials_path {
            if let Ok(raw) = fs::read_to_string(path) {
                if let Ok(saved) = serde_json::from_str::<StoredTrackerMap>(&raw) {
                    projects = saved.projects;
                }
            }
        }

        Self {
            fallback_config,
            projects: RwLock::new(projects),
            filter_options_cache: RwLock::new(HashMap::new()),
            credentials_path,
        }
    }

    fn resolve_entry(&self, project_id: &str) -> StoredProjectTracker {
        let map = self.projects.read().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = map.get(project_id) {
            return entry.clone();
        }
        StoredProjectTracker {
            tracker_kind: self.fallback_config.tracker_kind,
            base_url: self.fallback_config.base_url.clone(),
            project_key: self.fallback_config.project_key.clone(),
            email: env::var(self.fallback_config.email_env.trim()).unwrap_or_default(),
            api_token: env::var(self.fallback_config.api_token_env.trim()).unwrap_or_default(),
        }
    }

    fn is_configured_entry(entry: &StoredProjectTracker) -> bool {
        match entry.tracker_kind {
            IssueTrackerKind::None => false,
            IssueTrackerKind::Jira => {
                !entry.base_url.trim().is_empty() && !entry.api_token.trim().is_empty()
            }
            IssueTrackerKind::Linear => !entry.api_token.trim().is_empty(),
        }
    }

    fn normalize_base_url(raw: &str) -> String {
        let trimmed = raw.trim().trim_end_matches('/');
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            trimmed.to_string()
        } else {
            format!("https://{trimmed}")
        }
    }

    fn run_curl_with_config(
        config_lines: &str,
        extra_args: &[&str],
        url: &str,
    ) -> Result<std::process::Output, DomainError> {
        let mut child = Command::new("curl")
            .args(["-sSL", "--fail-with-body", "-K", "-"])
            .args(extra_args)
            .arg(url)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|err| DomainError::Integration(format!("Failed to launch curl: {err}")))?;

        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(config_lines.as_bytes());
        }

        child
            .wait_with_output()
            .map_err(|err| DomainError::Integration(format!("Failed to read curl output: {err}")))
    }

    fn escape_curl_config_value(value: &str) -> String {
        value
            .trim()
            .replace(['\r', '\n'], "")
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
    }

    fn jira_auth_config(entry: &StoredProjectTracker, base: &str) -> String {
        let token = Self::escape_curl_config_value(&entry.api_token);
        let is_cloud = base.to_lowercase().contains(".atlassian.net");
        if is_cloud && !entry.email.trim().is_empty() {
            let mail = Self::escape_curl_config_value(&entry.email);
            format!("user = \"{mail}:{token}\"\n")
        } else {
            format!("header = \"Authorization: Bearer {token}\"\n")
        }
    }

    fn escape_jql(value: &str) -> String {
        value.replace('\\', "\\\\").replace('"', "\\\"")
    }

    fn looks_like_issue_key(text: &str) -> bool {
        let Some((left, right)) = text.split_once('-') else {
            return false;
        };
        !left.is_empty()
            && left.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
            && !right.is_empty()
            && right.chars().all(|c| c.is_ascii_digit())
    }

    fn build_jira_jql(project_key: &str, filter: &IssueFilter) -> String {
        let mut clauses: Vec<String> = Vec::new();
        let proj = project_key.trim();
        if !proj.is_empty() {
            clauses.push(format!("project = \"{}\"", Self::escape_jql(proj)));
        }

        if let Some(q) = filter.query.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let escaped = Self::escape_jql(q);
            if Self::looks_like_issue_key(q) {
                clauses.push(format!("(key = \"{escaped}\" OR text ~ \"{escaped}\")"));
            } else {
                clauses.push(format!("text ~ \"{escaped}\""));
            }
        }

        if let Some(status) = filter
            .status
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            clauses.push(format!("status = \"{}\"", Self::escape_jql(status)));
        }

        if let Some(assignee) = filter
            .assignee
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if assignee.eq_ignore_ascii_case(ASSIGNEE_CURRENT_USER) {
                clauses.push("assignee = currentUser()".to_string());
            } else {
                clauses.push(format!("assignee ~ \"{}\"", Self::escape_jql(assignee)));
            }
        }

        if let Some(itype) = filter
            .issue_type
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            clauses.push(format!("issuetype = \"{}\"", Self::escape_jql(itype)));
        }

        if let Some(release) = filter
            .release
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            clauses.push(format!("fixVersion = \"{}\"", Self::escape_jql(release)));
        }

        if let Some(epic) = filter
            .epic
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let escaped = Self::escape_jql(epic);
            clauses.push(format!(
                "(\"Epic Link\" = \"{escaped}\" OR parent = \"{escaped}\")"
            ));
        }

        if clauses.is_empty() {
            "ORDER BY updated DESC".to_string()
        } else {
            format!("{} ORDER BY updated DESC", clauses.join(" AND "))
        }
    }

    fn fetch_jira(
        entry: &StoredProjectTracker,
        filter: &IssueFilter,
    ) -> Result<Vec<TrackerIssue>, DomainError> {
        let token = entry.api_token.trim();
        if token.is_empty() {
            return Err(DomainError::Integration(
                "Jira API token / PAT is not configured".to_string(),
            ));
        }
        let base = Self::normalize_base_url(&entry.base_url);
        let jql = Self::build_jira_jql(&entry.project_key, filter);

        let payload = json!({
            "jql": jql,
            "maxResults": MAX_ISSUES_FETCH,
            "fields": ["summary", "status", "description", "issuetype", "assignee", "fixVersions", "parent"]
        })
        .to_string();

        let is_cloud = base.to_lowercase().contains(".atlassian.net");
        let endpoint = if is_cloud {
            format!("{base}/rest/api/3/search/jql")
        } else {
            format!("{base}/rest/api/2/search")
        };

        let auth_cfg = Self::jira_auth_config(entry, &base);
        let output = Self::run_curl_with_config(
            &auth_cfg,
            &[
                "-H",
                "Accept: application/json",
                "-H",
                "Content-Type: application/json",
                "-X",
                "POST",
                "-d",
                &payload,
            ],
            &endpoint,
        )?;

        if !output.status.success() {
            let err_body = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let err_std = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let combined_lower = format!("{err_std} {err_body}").to_lowercase();
            if combined_lower.contains("401")
                || combined_lower.contains("403")
                || combined_lower.contains("captcha")
                || combined_lower.contains("unauthorized")
            {
                return Err(DomainError::Integration(
                    "Jira authentication denied (HTTP 401/403 or CAPTCHA required). Verify your PAT or sign in via browser to clear CAPTCHA before retrying."
                        .to_string(),
                ));
            }
            let detail = if !err_body.is_empty() { err_body } else { err_std };
            return Err(DomainError::Integration(format!(
                "Jira request failed: {detail}"
            )));
        }

        let json: Value = serde_json::from_slice(&output.stdout)
            .map_err(|err| DomainError::Integration(format!("Invalid Jira JSON: {err}")))?;
        let issues = json
            .get("issues")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        Ok(issues
            .into_iter()
            .filter_map(|item| {
                let key = item.get("key")?.as_str()?.to_string();
                let fields = item.get("fields")?;
                let title = fields
                    .get("summary")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let status = fields
                    .pointer("/status/name")
                    .and_then(Value::as_str)
                    .unwrap_or("Open")
                    .to_string();
                let issue_type = fields
                    .pointer("/issuetype/name")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let assignee = fields
                    .pointer("/assignee/displayName")
                    .or_else(|| fields.pointer("/assignee/name"))
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let epic_key = fields
                    .pointer("/parent/key")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let fix_versions = fields
                    .get("fixVersions")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.get("name").and_then(Value::as_str))
                            .map(str::to_string)
                            .collect()
                    })
                    .unwrap_or_default();
                let description = fields
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();

                Some(TrackerIssue {
                    url: Some(format!("{base}/browse/{key}")),
                    key,
                    title,
                    description,
                    status,
                    issue_type,
                    assignee,
                    epic_key,
                    fix_versions,
                })
            })
            .collect())
    }

    fn fetch_linear(
        entry: &StoredProjectTracker,
        filter: &IssueFilter,
    ) -> Result<Vec<TrackerIssue>, DomainError> {
        let token = entry.api_token.trim();
        if token.is_empty() {
            return Err(DomainError::Integration(
                "Linear API key is not configured".to_string(),
            ));
        }
        let gql = json!({
            "query": "query($first: Int!) { issues(first: $first, orderBy: updatedAt) { nodes { identifier title description url state { name } assignee { name } parent { identifier } cycle { name } labels { nodes { name } } } } }",
            "variables": { "first": MAX_ISSUES_FETCH }
        })
        .to_string();

        let auth_cfg = format!(
            "header = \"Authorization: {}\"\n",
            Self::escape_curl_config_value(token)
        );
        let output = Self::run_curl_with_config(
            &auth_cfg,
            &["-H", "Content-Type: application/json", "-X", "POST", "-d", &gql],
            "https://api.linear.app/graphql",
        )?;

        if !output.status.success() {
            return Err(DomainError::Integration(
                String::from_utf8_lossy(&output.stderr).trim().to_string(),
            ));
        }

        let json: Value = serde_json::from_slice(&output.stdout)
            .map_err(|err| DomainError::Integration(format!("Invalid Linear JSON: {err}")))?;
        let nodes = json
            .pointer("/data/issues/nodes")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        let q_needle = filter
            .query
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let status_needle = filter
            .status
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let assignee_needle = filter
            .assignee
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let type_needle = filter
            .issue_type
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let release_needle = filter
            .release
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let epic_needle = filter
            .epic
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());

        Ok(nodes
            .into_iter()
            .filter_map(|item| {
                let key = item.get("identifier")?.as_str()?.to_string();
                let title = item.get("title")?.as_str()?.to_string();
                let description = item
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let status = item
                    .pointer("/state/name")
                    .and_then(Value::as_str)
                    .unwrap_or("Open")
                    .to_string();
                let assignee = item
                    .pointer("/assignee/name")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let epic_key = item
                    .pointer("/parent/identifier")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let issue_type = item
                    .pointer("/labels/nodes/0/name")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let fix_versions = item
                    .pointer("/cycle/name")
                    .and_then(Value::as_str)
                    .map(|c| vec![c.to_string()])
                    .unwrap_or_default();
                let url = item.get("url").and_then(Value::as_str).map(str::to_string);

                if let Some(ref n) = q_needle {
                    if !key.to_lowercase().contains(n) && !title.to_lowercase().contains(n) {
                        return None;
                    }
                }
                if let Some(ref n) = status_needle {
                    if status.to_lowercase() != *n {
                        return None;
                    }
                }
                if let Some(ref n) = assignee_needle {
                    if n != ASSIGNEE_CURRENT_USER
                        && !assignee
                            .as_deref()
                            .unwrap_or_default()
                            .to_lowercase()
                            .contains(n)
                    {
                        return None;
                    }
                }
                if let Some(ref n) = type_needle {
                    if !issue_type
                        .as_deref()
                        .unwrap_or_default()
                        .to_lowercase()
                        .contains(n)
                    {
                        return None;
                    }
                }
                if let Some(ref n) = release_needle {
                    if !fix_versions.iter().any(|v| v.to_lowercase().contains(n)) {
                        return None;
                    }
                }
                if let Some(ref n) = epic_needle {
                    if !epic_key
                        .as_deref()
                        .unwrap_or_default()
                        .to_lowercase()
                        .contains(n)
                    {
                        return None;
                    }
                }

                Some(TrackerIssue {
                    key,
                    title,
                    description,
                    status,
                    issue_type,
                    assignee,
                    epic_key,
                    fix_versions,
                    url,
                })
            })
            .collect())
    }
    fn jira_get_json(entry: &StoredProjectTracker, path: &str) -> Option<Value> {
        let token = entry.api_token.trim();
        if token.is_empty() || entry.base_url.trim().is_empty() {
            return None;
        }
        let base = Self::normalize_base_url(&entry.base_url);
        let auth_cfg = Self::jira_auth_config(entry, &base);
        let output = Self::run_curl_with_config(
            &auth_cfg,
            &["-H", "Accept: application/json"],
            &format!("{base}{path}"),
        )
        .ok()?;
        if !output.status.success() {
            return None;
        }
        serde_json::from_slice(&output.stdout).ok()
    }

    fn fetch_jira_filter_options(entry: &StoredProjectTracker) -> (Vec<String>, Vec<String>) {
        let proj = entry.project_key.trim();
        if proj.is_empty() {
            return (Vec::new(), Vec::new());
        }
        let api_ver = if entry.base_url.to_lowercase().contains(".atlassian.net") {
            "3"
        } else {
            "2"
        };

        let mut statuses = Vec::new();
        if let Some(val) = Self::jira_get_json(entry, &format!("/rest/api/{api_ver}/project/{proj}/statuses")) {
            if let Some(arr) = val.as_array() {
                for group in arr {
                    if let Some(list) = group.get("statuses").and_then(Value::as_array) {
                        for st in list {
                            if let Some(name) = st.get("name").and_then(Value::as_str) {
                                if !statuses.iter().any(|s: &String| s == name) {
                                    statuses.push(name.to_string());
                                }
                            }
                        }
                    }
                }
            }
        }

        let mut releases = Vec::new();
        if let Some(val) = Self::jira_get_json(entry, &format!("/rest/api/{api_ver}/project/{proj}/versions")) {
            if let Some(arr) = val.as_array() {
                for ver in arr.iter().rev() {
                    if ver.get("archived").and_then(Value::as_bool).unwrap_or(false) {
                        continue;
                    }
                    if let Some(name) = ver.get("name").and_then(Value::as_str) {
                        if !releases.iter().any(|r: &String| r == name) {
                            releases.push(name.to_string());
                        }
                    }
                }
            }
        }

        (statuses, releases)
    }
}

impl IssueTrackerProvider for ConfiguredIssueTrackerProvider {
    fn provider_kind(&self, project_id: &str) -> IssueTrackerKind {
        self.resolve_entry(project_id).tracker_kind
    }

    fn is_configured(&self, project_id: &str) -> bool {
        Self::is_configured_entry(&self.resolve_entry(project_id))
    }

    fn get_config(&self, project_id: &str) -> TrackerConfigView {
        let entry = self.resolve_entry(project_id);
        TrackerConfigView {
            tracker_kind: entry.tracker_kind,
            base_url: entry.base_url.clone(),
            project_key: entry.project_key.clone(),
            email: entry.email.clone(),
            has_token: !entry.api_token.trim().is_empty(),
            configured: Self::is_configured_entry(&entry),
        }
    }

    fn update_config(
        &self,
        project_id: &str,
        input: TrackerConfigInput,
    ) -> Result<TrackerConfigView, DomainError> {
        let mut map = self
            .projects
            .write()
            .map_err(|_| DomainError::Integration("Tracker map lock poisoned".to_string()))?;

        let existing_token = map
            .get(project_id)
            .map(|e| e.api_token.clone())
            .unwrap_or_default();

        let next_token = match input.api_token {
            Some(tok) if !tok.trim().is_empty() => tok.trim().to_string(),
            _ if input.tracker_kind == IssueTrackerKind::None => String::new(),
            _ => existing_token,
        };

        let entry = StoredProjectTracker {
            tracker_kind: input.tracker_kind,
            base_url: input.base_url.trim().to_string(),
            project_key: input.project_key.trim().to_string(),
            email: input.email.trim().to_string(),
            api_token: next_token,
        };

        map.insert(project_id.to_string(), entry.clone());
        if let Ok(mut cache) = self.filter_options_cache.write() {
            cache.remove(project_id);
        }

        if let Some(ref path) = self.credentials_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let payload = StoredTrackerMap {
                projects: map.clone(),
            };
            let raw = serde_json::to_string_pretty(&payload).map_err(|err| {
                DomainError::Filesystem(format!("Failed to serialize tracker credentials: {err}"))
            })?;
            fs::write(path, raw).map_err(|err| {
                DomainError::Filesystem(format!("Failed to save tracker credentials: {err}"))
            })?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
            }
        }

        Ok(TrackerConfigView {
            tracker_kind: entry.tracker_kind,
            base_url: entry.base_url.clone(),
            project_key: entry.project_key.clone(),
            email: entry.email.clone(),
            has_token: !entry.api_token.trim().is_empty(),
            configured: Self::is_configured_entry(&entry),
        })
    }

    fn list_issues(
        &self,
        project_id: &str,
        filter: &IssueFilter,
    ) -> Result<Vec<TrackerIssue>, DomainError> {
        let entry = self.resolve_entry(project_id);
        if !Self::is_configured_entry(&entry) {
            return Ok(Vec::new());
        }
        match entry.tracker_kind {
            IssueTrackerKind::None => Ok(Vec::new()),
            IssueTrackerKind::Jira => Self::fetch_jira(&entry, filter),
            IssueTrackerKind::Linear => Self::fetch_linear(&entry, filter),
        }
    }

    fn list_filter_options(&self, project_id: &str) -> (Vec<String>, Vec<String>) {
        if let Ok(cache) = self.filter_options_cache.read() {
            if let Some(cached) = cache.get(project_id) {
                return cached.clone();
            }
        }
        let entry = self.resolve_entry(project_id);
        if !Self::is_configured_entry(&entry) {
            return (Vec::new(), Vec::new());
        }
        let fetched = match entry.tracker_kind {
            IssueTrackerKind::Jira => Self::fetch_jira_filter_options(&entry),
            _ => (Vec::new(), Vec::new()),
        };
        if !fetched.0.is_empty() || !fetched.1.is_empty() {
            if let Ok(mut cache) = self.filter_options_cache.write() {
                cache.insert(project_id.to_string(), fetched.clone());
            }
        }
        fetched
    }

    fn get_issue(&self, project_id: &str, key: &str) -> Result<TrackerIssue, DomainError> {
        let filter = IssueFilter {
            query: Some(key.to_string()),
            ..Default::default()
        };
        let issues = self.list_issues(project_id, &filter)?;
        issues
            .into_iter()
            .find(|issue| issue.key.eq_ignore_ascii_case(key))
            .ok_or_else(|| DomainError::NotFound(format!("Issue '{key}' not found")))
    }
}
