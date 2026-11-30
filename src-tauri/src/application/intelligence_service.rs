use std::path::Path;
use std::sync::Arc;

use crate::application::session_service::SessionService;
use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{
    HandoffResult, IssueFilter, IssueListResponse, McpServerItem, RuleItem, SkillItem,
    TrackerConfigInput, TrackerConfigView, MAX_SESSION_NAME_LEN,
};
use crate::domain::ports::intelligence::AgentIntelligenceProvider;
use crate::domain::ports::issue_tracker::IssueTrackerProvider;
use crate::domain::ports::pty::{PtyExitCallback, PtyOutputCallback};
use crate::domain::ports::repository::{ProjectRepository, SessionRepository};
use crate::utils::path::truncate_tail_utf8;

const HANDOFF_CONTEXT_MAX_BYTES: usize = 2_400;

/// Application service orchestrating Rules, MCP servers, Skills, Issue Trackers, and CLI Handoff.
pub struct IntelligenceService {
    project_repo: Arc<dyn ProjectRepository>,
    session_repo: Arc<dyn SessionRepository>,
    session_service: Arc<SessionService>,
    intelligence_provider: Arc<dyn AgentIntelligenceProvider>,
    issue_tracker: Arc<dyn IssueTrackerProvider>,
}

impl IntelligenceService {
    /// Creates a new `IntelligenceService`.
    ///
    /// # Args
    /// * `project_repo` - Project repository port.
    /// * `session_repo` - Session repository port.
    /// * `session_service` - Session lifecycle service (used for CLI handoff).
    /// * `intelligence_provider` - Port for rules, MCP servers, and skills.
    /// * `issue_tracker` - External issue tracker provider port.
    ///
    /// # Returns
    /// Initialized `IntelligenceService`.
    pub fn new(
        project_repo: Arc<dyn ProjectRepository>,
        session_repo: Arc<dyn SessionRepository>,
        session_service: Arc<SessionService>,
        intelligence_provider: Arc<dyn AgentIntelligenceProvider>,
        issue_tracker: Arc<dyn IssueTrackerProvider>,
    ) -> Self {
        Self {
            project_repo,
            session_repo,
            session_service,
            intelligence_provider,
            issue_tracker,
        }
    }

    /// Lists project and global rule/memory files for a project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// List of `RuleItem` entries.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Filesystem`.
    pub fn list_rules(
        &self,
        project_id: &str,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<RuleItem>, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.intelligence_provider
            .list_rules(Path::new(&project.path), agent_type)
    }

    /// Enables or disables a rule file.
    ///
    /// # Args
    /// * `rule_path` - Absolute path to the rule file.
    /// * `enabled` - Desired active state.
    ///
    /// # Returns
    /// Updated `RuleItem`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn toggle_rule(&self, rule_path: &str, enabled: bool) -> Result<RuleItem, DomainError> {
        self.intelligence_provider
            .toggle_rule(Path::new(rule_path), enabled)
    }

    /// Lists MCP servers discovered for a project and global CLI configs.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// List of `McpServerItem` entries.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Filesystem`.
    pub fn list_mcp_servers(
        &self,
        project_id: &str,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<McpServerItem>, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.intelligence_provider
            .list_mcp_servers(Path::new(&project.path), agent_type)
    }

    /// Toggles an MCP server's enabled state in its config JSON file.
    ///
    /// # Args
    /// * `source_path` - Path to the MCP config file.
    /// * `server_name` - Server key name.
    /// * `enabled` - Desired enabled state.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn toggle_mcp_server(
        &self,
        source_path: &str,
        server_name: &str,
        enabled: bool,
    ) -> Result<(), DomainError> {
        self.intelligence_provider
            .toggle_mcp_server(Path::new(source_path), server_name, enabled)
    }

    /// Lists skills discovered for a project and global CLI skill directories.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// List of `SkillItem` entries.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Filesystem`.
    pub fn list_skills(
        &self,
        project_id: &str,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<SkillItem>, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.intelligence_provider
            .list_skills(Path::new(&project.path), agent_type)
    }

    /// Queries available models dynamically from the installed CLI runtime.
    ///
    /// # Args
    /// * `agent_type` - Target CLI agent runtime.
    ///
    /// # Returns
    /// Ordered list of model display names.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` on execution failure.
    pub fn list_agent_models(&self, agent_type: AgentType) -> Result<Vec<String>, DomainError> {
        self.intelligence_provider.list_agent_models(agent_type)
    }

    /// Returns the sanitized external issue tracker configuration for a project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// `TrackerConfigView`.
    pub fn get_tracker_config(&self, project_id: &str) -> TrackerConfigView {
        self.issue_tracker.get_config(project_id)
    }

    /// Updates and persists the external issue tracker configuration for a project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `input` - New tracker configuration payload.
    ///
    /// # Returns
    /// Updated `TrackerConfigView`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    pub fn configure_issue_tracker(
        &self,
        project_id: &str,
        input: TrackerConfigInput,
    ) -> Result<TrackerConfigView, DomainError> {
        self.issue_tracker.update_config(project_id, input)
    }

    /// Lists issues from the configured external tracker for a project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `filter` - Search, assignee, issue type, release, and epic filter criteria.
    ///
    /// # Returns
    /// `IssueListResponse` containing provider metadata and issues.
    ///
    /// # Errors
    /// Returns `DomainError::Integration` on provider failure.
    pub fn list_issues(
        &self,
        project_id: &str,
        filter: &IssueFilter,
    ) -> Result<IssueListResponse, DomainError> {
        let provider = self.issue_tracker.provider_kind(project_id);
        let configured = self.issue_tracker.is_configured(project_id);
        let (issues, available_statuses, available_releases) = if configured {
            let issues = self.issue_tracker.list_issues(project_id, filter)?;
            let (mut statuses, mut releases) = self.issue_tracker.list_filter_options(project_id);
            for issue in &issues {
                if !issue.status.is_empty() && !statuses.iter().any(|s| s == &issue.status) {
                    statuses.push(issue.status.clone());
                }
                for rel in &issue.fix_versions {
                    if !releases.iter().any(|r| r == rel) {
                        releases.push(rel.clone());
                    }
                }
            }
            (issues, statuses, releases)
        } else {
            (Vec::new(), Vec::new(), Vec::new())
        };
        Ok(IssueListResponse {
            provider,
            configured,
            issues,
            available_statuses,
            available_releases,
        })
    }

    /// Hands off an existing session to a newly spawned session using another CLI agent.
    ///
    /// # Args
    /// * `source_session_id` - Session to summarize and hand off from.
    /// * `target_agent` - Destination CLI agent runtime.
    /// * `note` - Optional user instruction appended to the handoff prompt.
    /// * `cols` - Initial terminal columns.
    /// * `rows` - Initial terminal rows.
    /// * `on_output` - Streaming output callback for the new PTY session.
    /// * `on_exit` - Exit callback for the new PTY session.
    ///
    /// # Returns
    /// `HandoffResult` containing the new `Session` and prepared handoff prompt text.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Pty`.
    pub fn handoff_session(
        &self,
        source_session_id: &str,
        target_agent: AgentType,
        note: Option<&str>,
        cols: u16,
        rows: u16,
        on_output: PtyOutputCallback,
        on_exit: PtyExitCallback,
    ) -> Result<HandoffResult, DomainError> {
        let source = self.session_repo.get_by_id(source_session_id)?;
        let snapshot_text = self
            .session_repo
            .get_snapshot(source_session_id)?
            .map(|snap| strip_ansi_sequences(&snap.scrollback_text))
            .unwrap_or_default();

        let excerpt = truncate_tail_utf8(snapshot_text.trim(), HANDOFF_CONTEXT_MAX_BYTES);
        let raw_title = format!("Handoff: {}", source.name);
        let new_name: String = raw_title.chars().take(MAX_SESSION_NAME_LEN).collect();

        let new_session = self.session_service.create_and_spawn(
            &source.project_id,
            &new_name,
            target_agent,
            cols,
            rows,
            on_output,
            on_exit,
        )?;

        let mut summary_preview = format!(
            "Continue work handed off from {} session '{}' ({}).",
            source.agent_type.as_str(),
            source.name,
            source.external_uuid.as_deref().unwrap_or(&source.id),
        );
        if let Some(extra) = note.map(str::trim).filter(|n| !n.is_empty()) {
            summary_preview.push_str("\n\nGoal / Focus:\n");
            summary_preview.push_str(extra);
        }
        if !excerpt.is_empty() {
            summary_preview.push_str("\n\nRecent terminal excerpt:\n```\n");
            summary_preview.push_str(&excerpt);
            summary_preview.push_str("\n```");
        }

        Ok(HandoffResult {
            session: new_session,
            summary_preview,
        })
    }
}

fn strip_ansi_sequences(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            if matches!(chars.peek(), Some('[')) {
                chars.next();
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            continue;
        }
        if ch != '\r' {
            out.push(ch);
        }
    }
    out
}
