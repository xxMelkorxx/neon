use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::config::schema::AgentProfileConfig;
use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{CommandSpec, Session};
use crate::domain::ports::agent::AgentAdapter;

/// Generic CLI adapter for agents supporting `--resume <uuid>` (such as `claude` and `qwen`).
pub struct GenericCliAdapter {
    agent_type: AgentType,
    profile: AgentProfileConfig,
}

impl GenericCliAdapter {
    /// Creates a new `GenericCliAdapter` for the given agent type and profile.
    ///
    /// # Args
    /// * `agent_type` - Supported CLI runtime (`Claude` or `Qwen`).
    /// * `profile` - Configured binary path and defaults.
    ///
    /// # Returns
    /// Initialized `GenericCliAdapter`.
    pub fn new(agent_type: AgentType, profile: AgentProfileConfig) -> Self {
        Self {
            agent_type,
            profile,
        }
    }
}

impl AgentAdapter for GenericCliAdapter {
    fn agent_type(&self) -> AgentType {
        self.agent_type
    }

    fn build_spawn_command(
        &self,
        project_path: &Path,
        _session: &Session,
    ) -> Result<CommandSpec, DomainError> {
        Ok(CommandSpec {
            program: self.profile.binary.clone(),
            args: Vec::new(),
            cwd: project_path.to_path_buf(),
            env: HashMap::new(),
        })
    }

    fn build_resume_command(
        &self,
        project_path: &Path,
        session: &Session,
    ) -> Result<CommandSpec, DomainError> {
        let mut args = Vec::new();
        if let Some(ref uuid) = session.external_uuid {
            if !uuid.trim().is_empty() {
                args.push("--resume".to_string());
                args.push(uuid.clone());
            }
        }
        Ok(CommandSpec {
            program: self.profile.binary.clone(),
            args,
            cwd: project_path.to_path_buf(),
            env: HashMap::new(),
        })
    }

    fn session_storage_dir(&self, _external_uuid: &str) -> Option<PathBuf> {
        None
    }

    fn disk_usage_bytes(&self, _external_uuid: &str) -> u64 {
        0
    }
}
