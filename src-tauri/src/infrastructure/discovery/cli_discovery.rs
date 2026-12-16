use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

use chrono::{DateTime, NaiveDateTime, Utc};
use rusqlite::{Connection, OpenFlags};
use uuid::Uuid;

use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{DiscoveredProject, DiscoveredSession};
use crate::domain::ports::discovery::ProjectDiscoveryProvider;
use crate::utils::path::{directory_size_bytes, encode_hyphen_project_path, is_safe_path_segment};
use crate::utils::process::{default_shell_binary, is_binary_in_path, new_background_command};

const AGY_DATA_REL: &str = ".gemini/antigravity-cli";
const AGY_SUMMARIES_DB: &str = "conversation_summaries.db";
const AGY_CONVERSATIONS_DIR: &str = "conversations";
const AGY_BRAIN_DIR: &str = "brain";

const ENCODED_PROJECT_STORES: &[(&str, AgentType)] = &[
    (".claude/projects", AgentType::Claude),
    (".qwen/projects", AgentType::Qwen),
];
const MARKER_DIRS: &[(&str, AgentType)] = &[
    (".agents", AgentType::Agy),
    (".gemini", AgentType::Agy),
    (".claude", AgentType::Claude),
    (".qwen", AgentType::Qwen),
];
const COMMON_WORKSPACE_ROOTS: &[&str] = &[
    "Documents/MyProjects",
    "Documents/Projects",
    "Projects",
    "Code",
    "dev",
    "source/repos",
];
const EMPTY_CHECK_MAX_BYTES: usize = 131_072;
const SESSION_DISCOVERY_CACHE_TTL: Duration = Duration::from_secs(30);

struct AgySummaryRow {
    conversation_id: String,
    title: String,
    step_count: i64,
    last_user_input_step_index: i64,
    last_modified_time: String,
    workspace_uris: String,
}

/// Discovers projects and on-disk sessions from `agy`, `claude`, `qwen`,
/// and local workspace marker directories.
#[derive(Clone, Default)]
pub struct CliProjectDiscovery {
    home_override: Option<PathBuf>,
    sessions_cache: Arc<RwLock<HashMap<String, (Instant, Vec<DiscoveredSession>)>>>,
    brain_size_cache: Arc<RwLock<HashMap<(String, String), u64>>>,
}

impl CliProjectDiscovery {
    /// Creates a discovery provider using the current user's home directory.
    ///
    /// # Returns
    /// Initialized `CliProjectDiscovery`.
    pub fn new() -> Self {
        Self {
            home_override: None,
            sessions_cache: Arc::new(RwLock::new(HashMap::new())),
            brain_size_cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    /// Creates a discovery provider anchored to a custom home directory (for testing).
    ///
    /// # Args
    /// * `home` - Custom root directory simulating `$HOME`.
    ///
    /// # Returns
    /// Initialized `CliProjectDiscovery`.
    pub fn with_home(home: PathBuf) -> Self {
        Self {
            home_override: Some(home),
            sessions_cache: Arc::new(RwLock::new(HashMap::new())),
            brain_size_cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    fn invalidate_sessions_cache(&self, project_path: &str) {
        if let Ok(mut cache) = self.sessions_cache.write() {
            cache.remove(&normalize_dir_path(project_path));
        }
    }

    fn resolve_home(&self) -> Option<PathBuf> {
        self.home_override.clone().or_else(dirs::home_dir)
    }

    fn scan_agy_projects(home: &Path, found: &mut HashMap<String, DiscoveredProject>) {
        let rows = read_agy_summary_rows(home);
        let mut counts_by_path: HashMap<PathBuf, usize> = HashMap::new();

        for row in rows {
            if !agy_conversation_exists_on_disk(home, &row.conversation_id) {
                continue;
            }
            for ws_path in parse_workspace_uris(&row.workspace_uris) {
                if ws_path.is_dir() {
                    *counts_by_path.entry(ws_path).or_insert(0) += 1;
                }
            }
        }

        for (ws_path, count) in counts_by_path {
            upsert_discovered(found, &ws_path, AgentType::Agy, count);
        }
    }

    fn cached_brain_size(&self, brain_dir: &Path, uuid: &str, modified_key: &str) -> u64 {
        let key = (uuid.to_string(), modified_key.to_string());
        if let Ok(cache) = self.brain_size_cache.read() {
            if let Some(&bytes) = cache.get(&key) {
                return bytes;
            }
        }
        let bytes = directory_size_bytes(brain_dir);
        if let Ok(mut cache) = self.brain_size_cache.write() {
            cache.insert(key, bytes);
        }
        bytes
    }

    fn discover_agy_sessions(&self, home: &Path, project_path: &str) -> Vec<DiscoveredSession> {
        let target_norm = normalize_dir_path(project_path);
        let agy_root = home.join(AGY_DATA_REL);
        let mut results = Vec::new();

        for row in read_agy_summary_rows(home) {
            if !agy_conversation_exists_on_disk(home, &row.conversation_id) {
                continue;
            }
            let matches_project = parse_workspace_uris(&row.workspace_uris)
                .iter()
                .any(|p| normalize_dir_path(&p.to_string_lossy()) == target_norm);
            if !matches_project {
                continue;
            }

            let db_file = agy_root
                .join(AGY_CONVERSATIONS_DIR)
                .join(format!("{}.db", row.conversation_id));
            let brain_dir = agy_root.join(AGY_BRAIN_DIR).join(&row.conversation_id);
            let db_bytes = fs::metadata(&db_file).map(|m| m.len()).unwrap_or(0);
            let brain_bytes =
                self.cached_brain_size(&brain_dir, &row.conversation_id, &row.last_modified_time);

            let is_empty = (row.last_user_input_step_index < 0 || row.step_count == 0)
                && row.title.trim().is_empty()
                && db_bytes < 65_536;
            let title = if row.title.trim().is_empty() {
                None
            } else {
                Some(row.title)
            };

            results.push(DiscoveredSession {
                external_uuid: row.conversation_id,
                title,
                agent_type: AgentType::Agy,
                disk_bytes: db_bytes + brain_bytes,
                is_empty,
                modified_at: parse_agy_timestamp(&row.last_modified_time),
            });
        }

        results
    }

    fn scan_encoded_projects_dir(
        home: &Path,
        rel_dir: &str,
        agent: AgentType,
        found: &mut HashMap<String, DiscoveredProject>,
    ) {
        let store_dir = home.join(rel_dir);
        let Ok(entries) = fs::read_dir(&store_dir) else {
            return;
        };

        for entry in entries.filter_map(Result::ok) {
            let entry_path = entry.path();
            if !entry_path.is_dir() {
                continue;
            }
            let Some(encoded) = entry_path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Some(decoded_path) = decode_hyphen_project_path(home, encoded) else {
                continue;
            };
            let session_count = count_unique_sessions(&entry_path);
            upsert_discovered(found, &decoded_path, agent, session_count);
        }
    }

    fn scan_workspace_markers(home: &Path, found: &mut HashMap<String, DiscoveredProject>) {
        for rel_root in COMMON_WORKSPACE_ROOTS {
            let root = home.join(rel_root);
            let Ok(entries) = fs::read_dir(&root) else {
                continue;
            };
            for entry in entries.filter_map(Result::ok) {
                let candidate = entry.path();
                if !candidate.is_dir() {
                    continue;
                }
                for (marker, agent) in MARKER_DIRS {
                    if candidate.join(marker).exists() {
                        upsert_discovered(found, &candidate, *agent, 0);
                    }
                }
            }
        }
    }
}

impl ProjectDiscoveryProvider for CliProjectDiscovery {
    fn discover_projects(&self) -> Result<Vec<DiscoveredProject>, DomainError> {
        let Some(home) = self.resolve_home() else {
            return Ok(Vec::new());
        };

        let mut found: HashMap<String, DiscoveredProject> = HashMap::new();
        Self::scan_agy_projects(&home, &mut found);
        for (rel_dir, agent) in ENCODED_PROJECT_STORES {
            Self::scan_encoded_projects_dir(&home, rel_dir, *agent, &mut found);
        }
        Self::scan_workspace_markers(&home, &mut found);

        let mut list: Vec<DiscoveredProject> = found.into_values().collect();
        list.sort_by(|a, b| {
            b.session_count
                .cmp(&a.session_count)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(list)
    }

    fn discover_project_sessions(
        &self,
        project_path: &str,
    ) -> Result<Vec<DiscoveredSession>, DomainError> {
        let Some(home) = self.resolve_home() else {
            return Ok(Vec::new());
        };

        let cache_key = normalize_dir_path(project_path);
        if let Ok(cache) = self.sessions_cache.read() {
            if let Some((cached_at, items)) = cache.get(&cache_key) {
                if cached_at.elapsed() < SESSION_DISCOVERY_CACHE_TTL {
                    return Ok(items.clone());
                }
            }
        }

        let mut sessions = self.discover_agy_sessions(&home, project_path);

        let encoded = encode_hyphen_project_path(project_path);
        for (rel_dir, agent) in ENCODED_PROJECT_STORES {
            let project_store = home.join(rel_dir).join(&encoded);
            if !project_store.is_dir() {
                continue;
            }
            for uuid in collect_session_uuids(&project_store) {
                sessions.push(inspect_session_on_disk(&project_store, &uuid, *agent));
            }
        }

        sessions.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
        if let Ok(mut cache) = self.sessions_cache.write() {
            cache.insert(cache_key, (Instant::now(), sessions.clone()));
        }
        Ok(sessions)
    }

    fn detect_installed_agents(&self) -> Vec<AgentType> {
        let shell_bin = default_shell_binary();
        let candidates: [(AgentType, &str); 4] = [
            (AgentType::Agy, "agy"),
            (AgentType::Claude, "claude"),
            (AgentType::Qwen, "qwen"),
            (AgentType::Zsh, shell_bin.as_str()),
        ];
        candidates
            .into_iter()
            .filter(|(_, bin)| is_binary_in_path(bin))
            .map(|(agent, _)| agent)
            .collect()
    }

    fn purge_cli_session_dirs(&self, project_path: &str) -> Result<(), DomainError> {
        self.invalidate_sessions_cache(project_path);
        let Some(home) = self.resolve_home() else {
            return Ok(());
        };
        let encoded = encode_hyphen_project_path(project_path);
        for (rel_dir, _) in ENCODED_PROJECT_STORES {
            let session_dir = home.join(rel_dir).join(&encoded);
            if session_dir.exists() {
                fs::remove_dir_all(&session_dir).map_err(|err| {
                    DomainError::Filesystem(format!("Failed to remove CLI session folder: {err}"))
                })?;
            }
        }
        Ok(())
    }

    fn delete_cli_session(
        &self,
        project_path: &str,
        agent_type: AgentType,
        external_uuid: &str,
    ) -> Result<(), DomainError> {
        self.invalidate_sessions_cache(project_path);
        if !is_safe_path_segment(external_uuid) {
            return Err(DomainError::Validation(
                "Invalid external session UUID".to_string(),
            ));
        }
        let Some(home) = self.resolve_home() else {
            return Ok(());
        };

        if agent_type == AgentType::Agy {
            if self.home_override.is_none() {
                let _ = new_background_command("agy")
                    .args(["conversations", "clean", "--yes", external_uuid])
                    .status();
            }
            let agy_root = home.join(AGY_DATA_REL);
            let brain_dir = agy_root.join(AGY_BRAIN_DIR).join(external_uuid);
            if brain_dir.is_dir() {
                let _ = fs::remove_dir_all(&brain_dir);
            }
            let db_file = agy_root
                .join(AGY_CONVERSATIONS_DIR)
                .join(format!("{external_uuid}.db"));
            if db_file.is_file() {
                let _ = fs::remove_file(&db_file);
            }
            return Ok(());
        }

        let Some(rel_dir) = store_dir_for_agent(agent_type) else {
            return Ok(());
        };

        let encoded = encode_hyphen_project_path(project_path);
        let store = home.join(rel_dir).join(encoded);

        let folder = store.join(external_uuid);
        if folder.is_dir() {
            fs::remove_dir_all(&folder).map_err(|err| {
                DomainError::Filesystem(format!("Failed to remove session folder: {err}"))
            })?;
        }

        let jsonl = store.join(format!("{external_uuid}.jsonl"));
        if jsonl.is_file() {
            fs::remove_file(&jsonl).map_err(|err| {
                DomainError::Filesystem(format!("Failed to remove session transcript: {err}"))
            })?;
        }

        let chats_dir = store.join("chats");
        if chats_dir.is_dir() {
            if let Ok(entries) = fs::read_dir(&chats_dir) {
                for entry in entries.filter_map(Result::ok) {
                    let fname = entry.file_name();
                    if fname.to_string_lossy().starts_with(external_uuid) {
                        let _ = fs::remove_file(entry.path());
                    }
                }
            }
        }

        Ok(())
    }
}

fn read_agy_summary_rows(home: &Path) -> Vec<AgySummaryRow> {
    let db_path = home.join(AGY_DATA_REL).join(AGY_SUMMARIES_DB);
    if !db_path.is_file() {
        return Vec::new();
    }

    // Prefer standard read-only open so SQLite sees live WAL commits; fall back to immutable if locked.
    let uri = format!("file:{}?mode=ro&immutable=1", db_path.to_string_lossy());
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI;
    let Ok(conn) = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .or_else(|_| Connection::open_with_flags(&uri, flags))
    else {
        return Vec::new();
    };

    let Ok(mut stmt) = conn.prepare(
        "SELECT conversation_id, title, step_count, last_user_input_step_index,
                last_modified_time, workspace_uris
         FROM conversation_summaries
         WHERE parent_conversation_id = ''",
    ) else {
        return Vec::new();
    };

    let Ok(rows) = stmt.query_map([], |row| {
        Ok(AgySummaryRow {
            conversation_id: row.get(0)?,
            title: row.get(1)?,
            step_count: row.get(2)?,
            last_user_input_step_index: row.get(3)?,
            last_modified_time: row.get(4)?,
            workspace_uris: row.get(5)?,
        })
    }) else {
        return Vec::new();
    };

    rows.filter_map(Result::ok).collect()
}

fn agy_conversation_exists_on_disk(home: &Path, uuid: &str) -> bool {
    let root = home.join(AGY_DATA_REL);
    root.join(AGY_CONVERSATIONS_DIR)
        .join(format!("{uuid}.db"))
        .is_file()
        || root.join(AGY_BRAIN_DIR).join(uuid).is_dir()
}

fn parse_workspace_uris(raw_json: &str) -> Vec<PathBuf> {
    let Ok(uris) = serde_json::from_str::<Vec<String>>(raw_json) else {
        return Vec::new();
    };
    uris.into_iter()
        .filter_map(|uri| {
            let stripped = uri.strip_prefix("file://").unwrap_or(&uri);
            let mut decoded = stripped
                .replace("%20", " ")
                .replace("%3A", ":")
                .replace("%3a", ":");
            // Windows file URIs look like `file:///C:/Users/...`, leaving a leading `/C:/...`.
            let bytes = decoded.as_bytes();
            if bytes.len() >= 3
                && bytes[0] == b'/'
                && bytes[1].is_ascii_alphabetic()
                && bytes[2] == b':'
            {
                decoded.remove(0);
            }
            if decoded.is_empty() {
                None
            } else {
                #[cfg(windows)]
                let decoded = decoded.replace('/', "\\");
                Some(PathBuf::from(decoded))
            }
        })
        .collect()
}

fn normalize_dir_path(raw: &str) -> String {
    let normalized = raw.replace('\\', "/").trim_end_matches('/').to_string();
    #[cfg(windows)]
    {
        normalized.to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        normalized
    }
}

fn parse_agy_timestamp(raw: &str) -> DateTime<Utc> {
    if let Ok(dt) = DateTime::parse_from_rfc3339(raw) {
        return dt.with_timezone(&Utc);
    }
    let normalized = raw.replace(' ', "T");
    if let Ok(dt) = DateTime::parse_from_rfc3339(&normalized) {
        return dt.with_timezone(&Utc);
    }
    if let Ok(naive) = NaiveDateTime::parse_from_str(raw, "%Y-%m-%d %H:%M:%S%.f") {
        return naive.and_utc();
    }
    Utc::now()
}

fn store_dir_for_agent(agent_type: AgentType) -> Option<&'static str> {
    ENCODED_PROJECT_STORES
        .iter()
        .find(|(_, a)| *a == agent_type)
        .map(|(dir, _)| *dir)
}

fn collect_session_uuids(store_dir: &Path) -> HashSet<String> {
    let mut uuids = HashSet::new();
    let Ok(entries) = fs::read_dir(store_dir) else {
        return uuids;
    };

    for entry in entries.filter_map(Result::ok) {
        let raw_name = entry.file_name();
        let name = raw_name.to_string_lossy();
        let candidate = name.strip_suffix(".jsonl").unwrap_or(&name);
        if Uuid::parse_str(candidate).is_ok() {
            uuids.insert(candidate.to_string());
        }
    }

    let chats_dir = store_dir.join("chats");
    if let Ok(chat_entries) = fs::read_dir(chats_dir) {
        for entry in chat_entries.filter_map(Result::ok) {
            let raw_name = entry.file_name();
            let name = raw_name.to_string_lossy();
            if let Some(stem) = name.split('.').next() {
                if Uuid::parse_str(stem).is_ok() {
                    uuids.insert(stem.to_string());
                }
            }
        }
    }

    uuids
}

fn count_unique_sessions(store_dir: &Path) -> usize {
    collect_session_uuids(store_dir).len()
}

fn inspect_session_on_disk(
    store_dir: &Path,
    uuid: &str,
    agent_type: AgentType,
) -> DiscoveredSession {
    let folder = store_dir.join(uuid);
    let jsonl = store_dir.join(format!("{uuid}.jsonl"));
    let chat_jsonl = store_dir.join("chats").join(format!("{uuid}.jsonl"));

    let mut disk_bytes = 0u64;
    let mut latest_mod = DateTime::<Utc>::UNIX_EPOCH;

    if folder.is_dir() {
        disk_bytes += directory_size_bytes(&folder);
        if let Ok(meta) = fs::metadata(&folder) {
            if let Ok(modified) = meta.modified() {
                latest_mod = latest_mod.max(DateTime::<Utc>::from(modified));
            }
        }
    }

    let transcript_path = if jsonl.is_file() {
        Some(&jsonl)
    } else if chat_jsonl.is_file() {
        Some(&chat_jsonl)
    } else {
        None
    };

    if let Some(tp) = transcript_path {
        if let Ok(meta) = fs::metadata(tp) {
            disk_bytes += meta.len();
            if let Ok(modified) = meta.modified() {
                latest_mod = latest_mod.max(DateTime::<Utc>::from(modified));
            }
        }
    }

    let is_empty = match transcript_path {
        None => true,
        Some(tp) => !transcript_has_user_activity(tp),
    };

    let title = extract_session_title(store_dir, uuid, transcript_path);

    DiscoveredSession {
        external_uuid: uuid.to_string(),
        title,
        agent_type,
        disk_bytes,
        is_empty,
        modified_at: if latest_mod == DateTime::<Utc>::UNIX_EPOCH {
            Utc::now()
        } else {
            latest_mod
        },
    }
}

fn extract_session_title(
    store_dir: &Path,
    uuid: &str,
    transcript_path: Option<&PathBuf>,
) -> Option<String> {
    let title_candidates = [
        store_dir.join("chats").join(format!("{uuid}.title.json")),
        store_dir.join(format!("{uuid}.title.json")),
    ];
    for candidate in title_candidates {
        if let Ok(raw) = fs::read_to_string(&candidate) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                for key in ["displayName", "title"] {
                    if let Some(text) = val.get(key).and_then(|v| v.as_str()) {
                        if let Some(clean) = normalize_title_snippet(text) {
                            return Some(clean);
                        }
                    }
                }
            }
        }
    }

    let path = transcript_path?;
    extract_title_from_jsonl(path)
}

fn extract_title_from_jsonl(path: &Path) -> Option<String> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file);
    let mut first_user_title: Option<String> = None;

    for line in reader.lines().take(60).filter_map(Result::ok) {
        if line.len() > EMPTY_CHECK_MAX_BYTES {
            continue;
        }
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) else {
            continue;
        };

        if val.get("type").and_then(|v| v.as_str()) == Some("summary") {
            if let Some(summary) = val.get("summary").and_then(|v| v.as_str()) {
                if let Some(clean) = normalize_title_snippet(summary) {
                    return Some(clean);
                }
            }
        }

        if first_user_title.is_none() {
            let is_user = val.get("type").and_then(|v| v.as_str()) == Some("user")
                || val.get("role").and_then(|v| v.as_str()) == Some("user");
            if is_user {
                if let Some(content) = extract_message_text(&val) {
                    if let Some(clean) = normalize_title_snippet(&content) {
                        first_user_title = Some(clean);
                    }
                }
            }
        }
    }

    first_user_title
}

fn extract_message_text(val: &serde_json::Value) -> Option<String> {
    let content = val
        .get("message")
        .and_then(|m| m.get("content"))
        .or_else(|| val.get("content"))?;

    if let Some(s) = content.as_str() {
        return Some(s.to_string());
    }
    if let Some(arr) = content.as_array() {
        for item in arr {
            if let Some(text) = item.get("text").and_then(|t| t.as_str()) {
                if !text.trim().is_empty() {
                    return Some(text.to_string());
                }
            }
        }
    }
    None
}

fn normalize_title_snippet(raw: &str) -> Option<String> {
    let first_line = raw
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && !line.starts_with('<'))?;
    let collapsed: String = first_line.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        None
    } else {
        Some(collapsed)
    }
}

fn transcript_has_user_activity(path: &Path) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut buf = vec![0u8; EMPTY_CHECK_MAX_BYTES];
    let Ok(n) = file.read(&mut buf) else {
        return false;
    };
    if n == 0 {
        return false;
    }
    let sample = String::from_utf8_lossy(&buf[..n]);
    sample.contains("\"role\":\"user\"")
        || sample.contains("\"role\": \"user\"")
        || sample.contains("\"type\":\"user\"")
        || sample.contains("\"type\": \"user\"")
}

fn upsert_discovered(
    found: &mut HashMap<String, DiscoveredProject>,
    path: &Path,
    agent: AgentType,
    session_count: usize,
) {
    let path_str = path.to_string_lossy().into_owned();
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&path_str)
        .to_string();

    found
        .entry(path_str.clone())
        .and_modify(|existing| {
            existing.session_count += session_count;
            if !existing.agents.contains(&agent) {
                existing.agents.push(agent);
            }
        })
        .or_insert(DiscoveredProject {
            name,
            path: path_str,
            source_agent: agent,
            agents: vec![agent],
            session_count,
        });
}

fn normalize_segment(segment: &str) -> String {
    segment
        .chars()
        .map(|c| match c {
            '.' | '_' | ' ' => '-',
            other => other,
        })
        .collect()
}

fn decode_hyphen_project_path(home: &Path, encoded: &str) -> Option<PathBuf> {
    let encoded_home = encode_hyphen_project_path(&home.to_string_lossy());
    if encoded == encoded_home {
        return Some(home.to_path_buf());
    }
    if let Some(rest) = encoded.strip_prefix(&encoded_home) {
        if let Some(after_sep) = rest.strip_prefix('-') {
            if let Some(found) = decode_recursive(home, after_sep) {
                return Some(found);
            }
        }
    }

    if let Some(remaining) = encoded.strip_prefix('-') {
        return decode_recursive(Path::new("/"), remaining);
    }

    // Windows drive-letter root encoded as `C--Users-...` or `D--Projects-...`.
    let bytes = encoded.as_bytes();
    if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b'-' && bytes[2] == b'-' {
        let drive_root = format!("{}:\\", bytes[0] as char);
        let rest = &encoded[3..];
        return decode_recursive(Path::new(&drive_root), rest);
    }

    None
}

fn decode_recursive(current: &Path, remaining: &str) -> Option<PathBuf> {
    if remaining.is_empty() {
        return Some(current.to_path_buf());
    }

    let entries = fs::read_dir(current).ok()?;
    let mut candidates: Vec<(String, PathBuf)> = entries
        .filter_map(Result::ok)
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            Some((normalize_segment(&name), e.path()))
        })
        .collect();

    candidates.sort_by(|a, b| b.0.len().cmp(&a.0.len()));

    for (norm, child_path) in candidates {
        if remaining == norm {
            return Some(child_path);
        }
        if let Some(rest) = remaining.strip_prefix(&norm) {
            if let Some(after_sep) = rest.strip_prefix('-') {
                if let Some(found) = decode_recursive(&child_path, after_sep) {
                    return Some(found);
                }
            }
        }
    }

    None
}
