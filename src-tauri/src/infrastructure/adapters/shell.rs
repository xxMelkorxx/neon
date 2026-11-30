use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::config::schema::AgentProfileConfig;
use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{CommandSpec, Session};
use crate::domain::ports::agent::AgentAdapter;

/// Adapter for a standard interactive login shell (`zsh`).
pub struct ShellAdapter {
    profile: AgentProfileConfig,
}

impl ShellAdapter {
    /// Creates a new `ShellAdapter` from its configured profile.
    ///
    /// # Args
    /// * `profile` - Configured shell binary path.
    ///
    /// # Returns
    /// Initialized `ShellAdapter`.
    pub fn new(profile: AgentProfileConfig) -> Self {
        Self { profile }
    }
}

impl AgentAdapter for ShellAdapter {
    fn agent_type(&self) -> AgentType {
        AgentType::Zsh
    }

    fn build_spawn_command(
        &self,
        project_path: &Path,
        _session: &Session,
    ) -> Result<CommandSpec, DomainError> {
        Ok(CommandSpec {
            program: self.profile.binary.clone(),
            args: vec!["-l".to_string()],
            cwd: project_path.to_path_buf(),
            env: HashMap::new(),
        })
    }

    fn build_resume_command(
        &self,
        project_path: &Path,
        session: &Session,
    ) -> Result<CommandSpec, DomainError> {
        self.build_spawn_command(project_path, session)
    }

    fn session_storage_dir(&self, _external_uuid: &str) -> Option<PathBuf> {
        None
    }

    fn disk_usage_bytes(&self, _external_uuid: &str) -> u64 {
        0
    }
}
