use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use crate::utils::process::new_background_command;

use serde_json::Value;

use crate::domain::enums::{AgentType, RuleScope};
use crate::domain::errors::DomainError;
use crate::domain::models::{McpServerItem, RuleItem, SkillItem};
use crate::domain::ports::intelligence::AgentIntelligenceProvider;

const DISABLED_SUFFIX: &str = ".disabled";
const CHARS_PER_TOKEN: usize = 4;
const EFFORT_SUFFIXES: &[&str] = &[" (Low)", " (Medium)", " (High)", " (XHigh)", " (Max)"];

/// Local filesystem implementation of `AgentIntelligenceProvider`.
#[derive(Clone, Default)]
pub struct LocalIntelligenceProvider;

impl LocalIntelligenceProvider {
    /// Creates a new `LocalIntelligenceProvider`.
    ///
    /// # Returns
    /// Initialized provider.
    pub fn new() -> Self {
        Self
    }

    fn estimate_tokens(bytes: u64) -> usize {
        if bytes == 0 {
            0
        } else {
            ((bytes as usize) / CHARS_PER_TOKEN).max(1)
        }
    }

    fn rule_item_from_path(path: &Path, scope: RuleScope) -> Option<RuleItem> {
        let meta = fs::metadata(path).ok()?;
        if !meta.is_file() {
            return None;
        }
        let raw_name = path.file_name()?.to_string_lossy().into_owned();
        let (name, enabled) = match raw_name.strip_suffix(DISABLED_SUFFIX) {
            Some(clean) => (clean.to_string(), false),
            None => (raw_name, true),
        };
        let size_bytes = meta.len();
        let path_str = path.to_string_lossy().into_owned();
        Some(RuleItem {
            id: path_str.clone(),
            name,
            path: path_str,
            scope,
            enabled,
            estimated_tokens: Self::estimate_tokens(size_bytes),
            size_bytes,
        })
    }

    fn push_rule_candidate(
        candidate: &Path,
        scope: RuleScope,
        seen: &mut HashSet<PathBuf>,
        out: &mut Vec<RuleItem>,
    ) {
        let disabled = PathBuf::from(format!("{}{}", candidate.display(), DISABLED_SUFFIX));
        for p in [candidate.to_path_buf(), disabled] {
            if p.is_file() && seen.insert(p.clone()) {
                if let Some(item) = Self::rule_item_from_path(&p, scope) {
                    out.push(item);
                }
            }
        }
    }

    fn collect_rule_dir(
        dir: &Path,
        scope: RuleScope,
        seen: &mut HashSet<PathBuf>,
        out: &mut Vec<RuleItem>,
    ) {
        let Ok(read_dir) = fs::read_dir(dir) else {
            return;
        };
        for entry in read_dir.filter_map(Result::ok) {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().into_owned();
            let is_md = fname.ends_with(".md") || fname.ends_with(".md.disabled");
            if is_md && seen.insert(path.clone()) {
                if let Some(item) = Self::rule_item_from_path(&path, scope) {
                    out.push(item);
                }
            }
        }
    }

    fn collect_mcp_from_file(
        path: &Path,
        scope: RuleScope,
        seen: &mut HashSet<(String, String)>,
        out: &mut Vec<McpServerItem>,
    ) {
        let Ok(raw) = fs::read_to_string(path) else {
            return;
        };
        let Ok(json) = serde_json::from_str::<Value>(&raw) else {
            return;
        };
        let Some(servers) = json
            .get("mcpServers")
            .and_then(Value::as_object)
            .or_else(|| json.as_object())
        else {
            return;
        };
        let source_path = path.to_string_lossy().into_owned();
        let scope_key = match scope {
            RuleScope::Project => "project",
            RuleScope::Global => "global",
        };
        for (name, cfg) in servers {
            let Some(cfg_obj) = cfg.as_object() else {
                continue;
            };
            let has_transport = cfg_obj.contains_key("command")
                || cfg_obj.contains_key("url")
                || cfg_obj.contains_key("serverUrl")
                || cfg_obj.contains_key("httpUrl");
            if !has_transport {
                continue;
            }
            if !seen.insert((scope_key.to_string(), name.clone())) {
                continue;
            }
            let url = cfg
                .get("serverUrl")
                .or_else(|| cfg.get("httpUrl"))
                .or_else(|| cfg.get("url"))
                .and_then(Value::as_str);
            let is_http = url.is_some();
            let command = url
                .map(str::to_string)
                .or_else(|| cfg.get("command").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_default();
            let args = cfg
                .get("args")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            let disabled = cfg
                .get("disabled")
                .and_then(Value::as_bool)
                .unwrap_or(false);

            out.push(McpServerItem {
                name: name.clone(),
                command,
                args,
                enabled: !disabled,
                scope,
                source_path: source_path.clone(),
                is_http,
            });
        }
    }

    fn collect_mcp_from_plugins_dir(
        plugins_dir: &Path,
        scope: RuleScope,
        seen: &mut HashSet<(String, String)>,
        out: &mut Vec<McpServerItem>,
    ) {
        let Ok(read_dir) = fs::read_dir(plugins_dir) else {
            return;
        };
        for entry in read_dir.filter_map(Result::ok) {
            let plugin_dir = entry.path();
            if !plugin_dir.is_dir() {
                continue;
            }
            for filename in ["mcp_config.json", ".mcp.json"] {
                let cfg_path = plugin_dir.join(filename);
                if cfg_path.is_file() {
                    Self::collect_mcp_from_file(&cfg_path, scope, seen, out);
                }
            }
        }
    }

    fn parse_skill_md(path: &Path, scope: RuleScope) -> Option<SkillItem> {
        let raw = fs::read_to_string(path).ok()?;
        let fallback_name = path
            .parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "skill".to_string());

        let mut name = fallback_name;
        let mut description = String::new();

        if let Some(rest) = raw.strip_prefix("---") {
            if let Some(end_idx) = rest.find("\n---") {
                let frontmatter = &rest[..end_idx];
                for line in frontmatter.lines() {
                    let trimmed = line.trim();
                    if let Some(val) = trimmed.strip_prefix("name:") {
                        let cleaned = val.trim().trim_matches('"').trim_matches('\'');
                        if !cleaned.is_empty() {
                            name = cleaned.to_string();
                        }
                    } else if let Some(val) = trimmed.strip_prefix("description:") {
                        let cleaned = val.trim().trim_matches('"').trim_matches('\'');
                        if !cleaned.is_empty() {
                            description = cleaned.to_string();
                        }
                    }
                }
            }
        }

        let invocation = format!("/{name}");
        Some(SkillItem {
            name,
            description,
            path: path.to_string_lossy().into_owned(),
            scope,
            invocation,
        })
    }

    fn collect_skills_in_dir(
        dir: &Path,
        scope: RuleScope,
        seen: &mut HashSet<String>,
        out: &mut Vec<SkillItem>,
    ) {
        let Ok(read_dir) = fs::read_dir(dir) else {
            return;
        };
        for entry in read_dir.filter_map(Result::ok) {
            let skill_md = entry.path().join("SKILL.md");
            if skill_md.is_file() {
                if let Some(item) = Self::parse_skill_md(&skill_md, scope) {
                    if seen.insert(item.name.clone()) {
                        out.push(item);
                    }
                }
            }
        }
    }
}

impl AgentIntelligenceProvider for LocalIntelligenceProvider {
    fn list_rules(
        &self,
        project_path: &Path,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<RuleItem>, DomainError> {
        let agent = agent_type.unwrap_or(AgentType::Agy);
        let mut seen = HashSet::new();
        let mut rules = Vec::new();

        let (project_files, project_dirs): (&[&str], &[&str]) = match agent {
            AgentType::Agy => (
                &["AGENTS.md", "AGENTS.local.md", "GEMINI.md", "GEMINI.local.md"],
                &[".agents/rules", ".agent/rules"],
            ),
            AgentType::Claude => (
                &["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", "AGENTS.local.md"],
                &[".claude/rules"],
            ),
            AgentType::Qwen => (
                &["AGENTS.md", "AGENTS.local.md", "QWEN.md", "QWEN.local.md"],
                &[".qwen/rules"],
            ),
            AgentType::Zsh => (&[], &[]),
        };

        for file in project_files {
            Self::push_rule_candidate(
                &project_path.join(file),
                RuleScope::Project,
                &mut seen,
                &mut rules,
            );
        }
        for rel_dir in project_dirs {
            Self::collect_rule_dir(
                &project_path.join(rel_dir),
                RuleScope::Project,
                &mut seen,
                &mut rules,
            );
        }

        if let Some(home) = dirs::home_dir() {
            let global_candidates: Vec<PathBuf> = match agent {
                AgentType::Agy => vec![
                    home.join(".gemini/GEMINI.md"),
                    home.join(".gemini/antigravity/global_rules.md"),
                ],
                AgentType::Claude => vec![home.join(".claude/CLAUDE.md")],
                AgentType::Qwen => vec![home.join(".qwen/QWEN.md")],
                AgentType::Zsh => vec![],
            };
            for cand in global_candidates {
                Self::push_rule_candidate(&cand, RuleScope::Global, &mut seen, &mut rules);
            }
            if agent == AgentType::Agy {
                Self::collect_rule_dir(
                    &home.join(".gemini/config/rules"),
                    RuleScope::Global,
                    &mut seen,
                    &mut rules,
                );
            }
        }

        rules.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(rules)
    }

    fn toggle_rule(&self, rule_path: &Path, enabled: bool) -> Result<RuleItem, DomainError> {
        if !rule_path.is_file() {
            return Err(DomainError::NotFound(format!(
                "Rule file not found: {}",
                rule_path.display()
            )));
        }

        let current_str = rule_path.to_string_lossy().into_owned();
        let is_allowed_rule = current_str.ends_with(".md")
            || current_str.ends_with(".md.disabled")
            || current_str.ends_with(".cursorrules")
            || current_str.ends_with(".cursorrules.disabled");
        if !is_allowed_rule {
            return Err(DomainError::Validation(
                "Only Markdown rule files can be toggled".to_string(),
            ));
        }

        let is_currently_disabled = current_str.ends_with(DISABLED_SUFFIX);
        let target_path = match (is_currently_disabled, enabled) {
            (true, true) => PathBuf::from(
                current_str
                    .strip_suffix(DISABLED_SUFFIX)
                    .unwrap_or(&current_str),
            ),
            (false, false) => PathBuf::from(format!("{current_str}{DISABLED_SUFFIX}")),
            _ => rule_path.to_path_buf(),
        };

        if target_path != rule_path {
            fs::rename(rule_path, &target_path).map_err(|err| {
                DomainError::Filesystem(format!("Failed to toggle rule file: {err}"))
            })?;
        }

        let scope = if let Some(home) = dirs::home_dir() {
            if target_path.starts_with(home.join(".gemini"))
                || target_path.starts_with(home.join(".claude"))
                || target_path.starts_with(home.join(".qwen"))
            {
                RuleScope::Global
            } else {
                RuleScope::Project
            }
        } else {
            RuleScope::Project
        };

        Self::rule_item_from_path(&target_path, scope)
            .ok_or_else(|| DomainError::Filesystem("Failed to inspect updated rule".to_string()))
    }

    fn list_mcp_servers(
        &self,
        project_path: &Path,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<McpServerItem>, DomainError> {
        let agent = agent_type.unwrap_or(AgentType::Agy);
        let mut servers = Vec::new();
        let mut seen = HashSet::new();

        for rel in [".mcp.json", ".agents/mcp_config.json", ".agent/mcp_config.json"] {
            let project_mcp = project_path.join(rel);
            if project_mcp.is_file() {
                Self::collect_mcp_from_file(
                    &project_mcp,
                    RuleScope::Project,
                    &mut seen,
                    &mut servers,
                );
            }
        }
        if agent == AgentType::Agy {
            for rel_plugins in [".agents/plugins", ".agent/plugins"] {
                Self::collect_mcp_from_plugins_dir(
                    &project_path.join(rel_plugins),
                    RuleScope::Project,
                    &mut seen,
                    &mut servers,
                );
            }
        }

        if let Some(home) = dirs::home_dir() {
            match agent {
                AgentType::Agy => {
                    for cfg in [
                        home.join(".gemini/config/mcp_config.json"),
                        home.join(".gemini/antigravity-cli/mcp_config.json"),
                        home.join(".gemini/antigravity/mcp_config.json"),
                    ] {
                        if cfg.is_file() {
                            Self::collect_mcp_from_file(
                                &cfg,
                                RuleScope::Global,
                                &mut seen,
                                &mut servers,
                            );
                        }
                    }
                    Self::collect_mcp_from_plugins_dir(
                        &home.join(".gemini/config/plugins"),
                        RuleScope::Global,
                        &mut seen,
                        &mut servers,
                    );
                }
                AgentType::Claude => {
                    for cfg in [home.join(".claude.json"), home.join(".claude/settings.json")] {
                        if cfg.is_file() {
                            Self::collect_mcp_from_file(
                                &cfg,
                                RuleScope::Global,
                                &mut seen,
                                &mut servers,
                            );
                        }
                    }
                }
                AgentType::Qwen => {
                    let cfg = home.join(".qwen/settings.json");
                    if cfg.is_file() {
                        Self::collect_mcp_from_file(
                            &cfg,
                            RuleScope::Global,
                            &mut seen,
                            &mut servers,
                        );
                    }
                }
                AgentType::Zsh => {}
            }
        }

        servers.sort_by(|a, b| {
            let scope_ord = (a.scope == RuleScope::Global).cmp(&(b.scope == RuleScope::Global));
            scope_ord.then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(servers)
    }

    fn toggle_mcp_server(
        &self,
        source_path: &Path,
        server_name: &str,
        enabled: bool,
    ) -> Result<(), DomainError> {
        if source_path.extension().and_then(|e| e.to_str()) != Some("json") {
            return Err(DomainError::Validation(
                "Only JSON MCP configuration files can be modified".to_string(),
            ));
        }
        let raw = fs::read_to_string(source_path).map_err(|err| {
            DomainError::Filesystem(format!("Failed to read MCP config: {err}"))
        })?;
        let mut json: Value = serde_json::from_str(&raw).map_err(|err| {
            DomainError::Validation(format!("Invalid JSON in MCP config: {err}"))
        })?;

        let server_obj = if let Some(map) = json.get_mut("mcpServers").and_then(Value::as_object_mut)
        {
            map.get_mut(server_name).and_then(Value::as_object_mut)
        } else {
            json.as_object_mut()
                .and_then(|map| map.get_mut(server_name))
                .and_then(Value::as_object_mut)
        }
        .ok_or_else(|| DomainError::NotFound(format!("MCP server '{server_name}' not found")))?;

        if enabled {
            server_obj.remove("disabled");
        } else {
            server_obj.insert("disabled".to_string(), Value::Bool(true));
        }

        let updated = serde_json::to_string_pretty(&json).map_err(|err| {
            DomainError::Filesystem(format!("Failed to serialize MCP config: {err}"))
        })?;
        fs::write(source_path, updated).map_err(|err| {
            DomainError::Filesystem(format!("Failed to write MCP config: {err}"))
        })
    }

    fn list_skills(
        &self,
        project_path: &Path,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<SkillItem>, DomainError> {
        let agent = agent_type.unwrap_or(AgentType::Agy);
        let mut seen = HashSet::new();
        let mut skills = Vec::new();

        Self::collect_skills_in_dir(
            &project_path.join(".agents/skills"),
            RuleScope::Project,
            &mut seen,
            &mut skills,
        );
        if agent == AgentType::Claude {
            Self::collect_skills_in_dir(
                &project_path.join(".claude/skills"),
                RuleScope::Project,
                &mut seen,
                &mut skills,
            );
        }

        if let Some(home) = dirs::home_dir() {
            match agent {
                AgentType::Agy => {
                    Self::collect_skills_in_dir(
                        &home.join(".gemini/antigravity-cli/builtin/skills"),
                        RuleScope::Global,
                        &mut seen,
                        &mut skills,
                    );
                    let plugins_dir = home.join(".gemini/config/plugins");
                    if let Ok(read_dir) = fs::read_dir(&plugins_dir) {
                        for entry in read_dir.filter_map(Result::ok) {
                            Self::collect_skills_in_dir(
                                &entry.path().join("skills"),
                                RuleScope::Global,
                                &mut seen,
                                &mut skills,
                            );
                        }
                    }
                }
                AgentType::Claude => {
                    Self::collect_skills_in_dir(
                        &home.join(".claude/skills"),
                        RuleScope::Global,
                        &mut seen,
                        &mut skills,
                    );
                }
                AgentType::Qwen => {
                    Self::collect_skills_in_dir(
                        &home.join(".qwen/skills"),
                        RuleScope::Global,
                        &mut seen,
                        &mut skills,
                    );
                }
                AgentType::Zsh => {}
            }
        }

        skills.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(skills)
    }

    fn list_agent_models(&self, agent_type: AgentType) -> Result<Vec<String>, DomainError> {
        match agent_type {
            AgentType::Agy => {
                let output = new_background_command("agy")
                    .arg("models")
                    .output()
                    .map_err(|err| {
                        DomainError::Filesystem(format!("Failed to execute agy models: {err}"))
                    })?;
                if !output.status.success() {
                    return Ok(Vec::new());
                }
                let stdout = String::from_utf8_lossy(&output.stdout);
                Ok(parse_agy_models_output(&stdout))
            }
            _ => Ok(Vec::new()),
        }
    }
}

/// Parses `agy models` CLI stdout into deduplicated model family display names.
///
/// # Args
/// * `raw` - Raw stdout from `agy models`.
///
/// # Returns
/// Ordered, deduplicated list of model display names.
pub fn parse_agy_models_output(raw: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut models = Vec::new();

    for line in raw.lines() {
        let cleaned = line.rsplit('\r').next().unwrap_or(line).trim();
        if cleaned.is_empty() || cleaned.starts_with("Fetching") {
            continue;
        }
        let Some((_id, rest)) = cleaned.split_once(char::is_whitespace) else {
            continue;
        };
        let mut display = rest.trim().to_string();
        if display.is_empty() {
            continue;
        }
        for suffix in EFFORT_SUFFIXES {
            if let Some(stripped) = display.strip_suffix(suffix) {
                display = stripped.trim().to_string();
                break;
            }
        }
        if !display.is_empty() && seen.insert(display.clone()) {
            models.push(display);
        }
    }

    models
}
