use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::config::schema::AgentProfileConfig;
use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{CommandSpec, Session};
use crate::domain::ports::agent::AgentAdapter;
use crate::utils::path::directory_size_bytes;
pub use crate::utils::proxy::extract_socks5h_proxy;
use crate::utils::proxy::detect_running_socks5h_proxy;

const AGY_BRAIN_RELATIVE_DIR: &str = ".gemini/antigravity-cli/brain";
const PROXY_ENV_KEYS: &[&str] = &["ALL_PROXY", "HTTPS_PROXY", "HTTP_PROXY"];

/// Adapter for the Antigravity CLI (`agy`).
pub struct AgyAdapter {
    profile: AgentProfileConfig,
}

impl AgyAdapter {
    /// Creates a new `AgyAdapter` using the given agent profile configuration.
    ///
    /// # Args
    /// * `profile` - Configured binary and default flags for `agy`.
    ///
    /// # Returns
    /// Initialized `AgyAdapter`.
    pub fn new(profile: AgentProfileConfig) -> Self {
        Self { profile }
    }

    fn push_common_flags(&self, args: &mut Vec<String>, session: &Session) {
        if let Some(ref model) = session.model {
            if !model.trim().is_empty() {
                args.push("--model".to_string());
                args.push(model.clone());
            }
        }
        args.push("--effort".to_string());
        args.push(session.effort.as_str().to_string());
        args.push("--mode".to_string());
        args.push(session.mode.as_str().to_string());
    }
    fn build_proxy_env() -> HashMap<String, String> {
        let mut env = HashMap::new();
        if let Some(proxy_url) = detect_running_socks5h_proxy() {
            for key in PROXY_ENV_KEYS {
                env.insert((*key).to_string(), proxy_url.clone());
            }
        }
        env
    }
}

impl AgentAdapter for AgyAdapter {
    fn agent_type(&self) -> AgentType {
        AgentType::Agy
    }

    fn build_spawn_command(
        &self,
        project_path: &Path,
        session: &Session,
    ) -> Result<CommandSpec, DomainError> {
        let mut args = Vec::new();
        self.push_common_flags(&mut args, session);
        Ok(CommandSpec {
            program: self.profile.binary.clone(),
            args,
            cwd: project_path.to_path_buf(),
            env: Self::build_proxy_env(),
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
        self.push_common_flags(&mut args, session);
        Ok(CommandSpec {
            program: self.profile.binary.clone(),
            args,
            cwd: project_path.to_path_buf(),
            env: Self::build_proxy_env(),
        })
    }

    fn session_storage_dir(&self, external_uuid: &str) -> Option<PathBuf> {
        if external_uuid.trim().is_empty() {
            return None;
        }
        dirs::home_dir().map(|home| home.join(AGY_BRAIN_RELATIVE_DIR).join(external_uuid))
    }

    fn disk_usage_bytes(&self, external_uuid: &str) -> u64 {
        self.session_storage_dir(external_uuid)
            .map(|dir| directory_size_bytes(&dir))
            .unwrap_or(0)
    }
}
