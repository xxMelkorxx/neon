use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{DiscoveredProject, DiscoveredSession};

/// Abstract port for discovering local workspace projects, CLI sessions, and installed agents.
pub trait ProjectDiscoveryProvider: Send + Sync {
    /// Scans configured CLI agent stores and workspace directories for known projects.
    ///
    /// # Returns
    /// Deduplicated list of discovered projects sorted by session count and name.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` if discovery encounters an unrecoverable error.
    fn discover_projects(&self) -> Result<Vec<DiscoveredProject>, DomainError>;

    /// Discovers existing on-disk CLI sessions belonging to a specific project directory.
    ///
    /// # Args
    /// * `project_path` - Absolute path of the project directory.
    ///
    /// # Returns
    /// List of `DiscoveredSession` records including empty-session detection.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` on I/O failure.
    fn discover_project_sessions(
        &self,
        project_path: &str,
    ) -> Result<Vec<DiscoveredSession>, DomainError>;

    /// Detects which supported CLI agent binaries are installed in the system `PATH`.
    ///
    /// # Returns
    /// List of available `AgentType` runtimes.
    fn detect_installed_agents(&self) -> Vec<AgentType>;

    /// Removes CLI-managed session metadata directories for a project path without touching source files.
    ///
    /// # Args
    /// * `project_path` - Absolute path of the project whose CLI session folder should be cleaned.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` if removal fails.
    fn purge_cli_session_dirs(&self, project_path: &str) -> Result<(), DomainError>;

    /// Permanently deletes a single CLI session's on-disk files/folder by external UUID.
    ///
    /// # Args
    /// * `project_path` - Absolute path of the owning project.
    /// * `agent_type` - CLI runtime owning the session.
    /// * `external_uuid` - Session UUID to remove.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` if removal fails.
    fn delete_cli_session(
        &self,
        project_path: &str,
        agent_type: AgentType,
        external_uuid: &str,
    ) -> Result<(), DomainError>;
}
