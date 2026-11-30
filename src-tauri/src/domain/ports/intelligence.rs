use std::path::Path;

use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{McpServerItem, RuleItem, SkillItem};

/// Abstract port for discovering and toggling AI agent rules, MCP servers, and skills.
pub trait AgentIntelligenceProvider: Send + Sync {
    /// Lists project and global rule/memory files with estimated token overhead.
    ///
    /// # Args
    /// * `project_path` - Root directory of the active project.
    ///
    /// # Returns
    /// Sorted list of `RuleItem` entries.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` on I/O failure.
    fn list_rules(
        &self,
        project_path: &Path,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<RuleItem>, DomainError>;

    /// Enables or disables a rule file non-destructively (via `.disabled` suffix).
    ///
    /// # Args
    /// * `rule_path` - Absolute path to the rule file.
    /// * `enabled` - Desired active state.
    ///
    /// # Returns
    /// Updated `RuleItem`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn toggle_rule(&self, rule_path: &Path, enabled: bool) -> Result<RuleItem, DomainError>;

    /// Lists MCP servers discovered across project and global configs for the active CLI.
    ///
    /// # Args
    /// * `project_path` - Root directory of the active project.
    /// * `agent_type` - Active CLI agent runtime (defaults to `Agy` when `None`).
    ///
    /// # Returns
    /// List of `McpServerItem` entries.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` on I/O failure.
    fn list_mcp_servers(
        &self,
        project_path: &Path,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<McpServerItem>, DomainError>;

    /// Toggles the `disabled` flag of a named MCP server inside its JSON config file.
    ///
    /// # Args
    /// * `source_path` - Path to the JSON config file defining the server.
    /// * `server_name` - Server key inside `mcpServers`.
    /// * `enabled` - Desired active state.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    fn toggle_mcp_server(
        &self,
        source_path: &Path,
        server_name: &str,
        enabled: bool,
    ) -> Result<(), DomainError>;

    /// Lists skills discovered in project and global skill folders for the active CLI.
    ///
    /// # Args
    /// * `project_path` - Root directory of the active project.
    /// * `agent_type` - Active CLI agent runtime (defaults to `Agy` when `None`).
    ///
    /// # Returns
    /// Sorted list of `SkillItem` entries.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` on I/O failure.
    fn list_skills(
        &self,
        project_path: &Path,
        agent_type: Option<AgentType>,
    ) -> Result<Vec<SkillItem>, DomainError>;

    /// Dynamically queries available model display names from the installed CLI runtime.
    ///
    /// # Args
    /// * `agent_type` - Target CLI agent runtime.
    ///
    /// # Returns
    /// Deduplicated list of model display names (empty if unsupported by the CLI).
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` if the CLI command fails.
    fn list_agent_models(&self, agent_type: AgentType) -> Result<Vec<String>, DomainError>;
}
