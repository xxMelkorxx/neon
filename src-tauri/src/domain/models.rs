use std::collections::HashMap;
use std::path::PathBuf;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::domain::enums::{
    AgentMode, AgentType, EffortLevel, GitFileStatus, IssueTrackerKind, RuleScope, SessionStatus,
    SessionTagColor,
};

/// Maximum character length allowed for a user-defined session name.
pub const MAX_SESSION_NAME_LEN: usize = 64;

/// Workspace project registered in Neon.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub default_agent: AgentType,
    pub sort_order: i32,
    pub created_at: DateTime<Utc>,
}

/// Terminal or AI CLI session belonging to a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Session {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub agent_type: AgentType,
    pub external_uuid: Option<String>,
    pub status: SessionStatus,
    pub tag_color: Option<SessionTagColor>,
    pub pinned: bool,
    pub is_empty: bool,
    pub model: Option<String>,
    pub effort: EffortLevel,
    pub mode: AgentMode,
    pub last_active_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
}

/// Saved terminal scrollback captured prior to session hibernation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionSnapshot {
    pub session_id: String,
    pub scrollback_text: String,
    pub updated_at: DateTime<Utc>,
}

/// Command invocation specification produced by an `AgentAdapter`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommandSpec {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub env: HashMap<String, String>,
}

/// Live resource consumption and external-lock status for a session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionMetrics {
    pub ram_mb: u64,
    pub disk_bytes: u64,
    pub is_open_externally: bool,
    pub proxy_stale: bool,
}

/// Provider-agnostic issue representation for external trackers (e.g. Jira, Linear).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrackerIssue {
    pub key: String,
    pub title: String,
    pub description: String,
    pub status: String,
    pub issue_type: Option<String>,
    pub assignee: Option<String>,
    pub epic_key: Option<String>,
    pub fix_versions: Vec<String>,
    pub url: Option<String>,
}

/// Filter criteria for querying issues from an external tracker.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct IssueFilter {
    pub query: Option<String>,
    pub status: Option<String>,
    pub assignee: Option<String>,
    pub issue_type: Option<String>,
    pub release: Option<String>,
    pub epic: Option<String>,
}

/// Workspace project auto-discovered from existing CLI agent session directories.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiscoveredProject {
    pub name: String,
    pub path: String,
    pub source_agent: AgentType,
    pub agents: Vec<AgentType>,
    pub session_count: usize,
}

/// Existing CLI session discovered on disk for a specific project path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiscoveredSession {
    pub external_uuid: String,
    pub title: Option<String>,
    pub agent_type: AgentType,
    pub disk_bytes: u64,
    pub is_empty: bool,
    pub modified_at: DateTime<Utc>,
}

/// Single file or directory entry returned by `FileSystemProvider`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
}

/// Local or remote Git branch entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitBranch {
    pub name: String,
    pub is_current: bool,
    pub is_remote: bool,
}

/// Compact Git commit entry for history visualization.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitCommit {
    pub hash: String,
    pub message: String,
    pub refs: String,
    pub relative_time: String,
}

/// Aggregated Git repository overview for a workspace directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitStatusSummary {
    pub is_repo: bool,
    pub current_branch: Option<String>,
    pub branches: Vec<GitBranch>,
    pub commits: Vec<GitCommit>,
    pub file_statuses: HashMap<String, GitFileStatus>,
}

/// Agent rule or memory file with toggle state and token overhead estimate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuleItem {
    pub id: String,
    pub name: String,
    pub path: String,
    pub scope: RuleScope,
    pub enabled: bool,
    pub estimated_tokens: usize,
    pub size_bytes: u64,
}

/// Configured MCP server entry parsed from CLI JSON configuration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct McpServerItem {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub enabled: bool,
    pub scope: RuleScope,
    pub source_path: String,
    pub is_http: bool,
}

/// Installed skill or plugin discovered from project or global skill directories.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SkillItem {
    pub name: String,
    pub description: String,
    pub path: String,
    pub scope: RuleScope,
    pub invocation: String,
}

/// Response returned when listing external tracker issues alongside provider status and filter options.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IssueListResponse {
    pub provider: IssueTrackerKind,
    pub configured: bool,
    pub issues: Vec<TrackerIssue>,
    pub available_statuses: Vec<String>,
    pub available_releases: Vec<String>,
}

/// Sanitized view of the active external issue tracker configuration (never exposes raw token).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrackerConfigView {
    pub tracker_kind: IssueTrackerKind,
    pub base_url: String,
    pub project_key: String,
    pub email: String,
    pub has_token: bool,
    pub configured: bool,
}

/// Payload for updating external issue tracker connection settings from the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrackerConfigInput {
    pub tracker_kind: IssueTrackerKind,
    pub base_url: String,
    pub project_key: String,
    pub email: String,
    pub api_token: Option<String>,
}

/// Result returned when handing off a session to another CLI agent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HandoffResult {
    pub session: Session,
    pub summary_preview: String,
}
