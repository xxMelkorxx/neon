use std::path::{Path, PathBuf};

use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{CommandSpec, Session};

/// Abstract CLI agent adapter port (implemented per CLI such as `agy`, `claude`, `zsh`).
pub trait AgentAdapter: Send + Sync {
    /// Returns the `AgentType` handled by this adapter.
    ///
    /// # Returns
    /// Supported `AgentType`.
    fn agent_type(&self) -> AgentType;

    /// Builds the command specification to launch a brand-new session.
    ///
    /// # Args
    /// * `project_path` - Working directory of the project.
    /// * `session` - Session metadata and configuration.
    ///
    /// # Returns
    /// Executable `CommandSpec`.
    ///
    /// # Errors
    /// Returns `DomainError::Adapter` if command construction fails.
    fn build_spawn_command(
        &self,
        project_path: &Path,
        session: &Session,
    ) -> Result<CommandSpec, DomainError>;

    /// Builds the command specification to resume an existing hibernated session.
    ///
    /// # Args
    /// * `project_path` - Working directory of the project.
    /// * `session` - Session metadata containing `external_uuid`.
    ///
    /// # Returns
    /// Executable `CommandSpec` with resume flags when supported.
    ///
    /// # Errors
    /// Returns `DomainError::Adapter` if resume cannot be constructed.
    fn build_resume_command(
        &self,
        project_path: &Path,
        session: &Session,
    ) -> Result<CommandSpec, DomainError>;

    /// Resolves the on-disk session storage directory for a given external UUID.
    ///
    /// # Args
    /// * `external_uuid` - External conversation identifier assigned by the CLI.
    ///
    /// # Returns
    /// `Some(PathBuf)` when the agent stores per-session files on disk.
    fn session_storage_dir(&self, external_uuid: &str) -> Option<PathBuf>;

    /// Computes total disk usage in bytes for a session's storage directory.
    ///
    /// # Args
    /// * `external_uuid` - External conversation identifier.
    ///
    /// # Returns
    /// Total bytes occupied on disk, or `0` if unavailable.
    fn disk_usage_bytes(&self, external_uuid: &str) -> u64;
}
