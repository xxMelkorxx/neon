use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::config::schema::AgentProfileConfig;
use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{CommandSpec, Session};
use crate::domain::ports::agent::AgentAdapter;
#[cfg(windows)]
use crate::utils::process::default_shell_binary;

/// Adapter for a standard interactive shell (`zsh` on Unix, PowerShell on Windows).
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
        #[cfg(windows)]
        let (program, args) = {
            let bin = if self.profile.binary.is_empty() || self.profile.binary.starts_with('/') {
                default_shell_binary()
            } else {
                self.profile.binary.clone()
            };
            let is_ps = bin.to_ascii_lowercase().contains("pwsh")
                || bin.to_ascii_lowercase().contains("powershell");
            let args = if is_ps {
                vec!["-NoLogo".to_string()]
            } else {
                Vec::new()
            };
            (bin, args)
        };

        #[cfg(not(windows))]
        let (program, args) = (self.profile.binary.clone(), vec!["-l".to_string()]);

        Ok(CommandSpec {
            program,
            args,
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
