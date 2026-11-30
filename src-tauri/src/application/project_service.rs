use std::fs;
use std::sync::Arc;

use chrono::Utc;
use uuid::Uuid;

use crate::config::schema::AppConfig;
use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{DiscoveredProject, Project};
use crate::domain::ports::discovery::ProjectDiscoveryProvider;
use crate::domain::ports::repository::ProjectRepository;
use crate::utils::path::expand_tilde;

/// Application use-case service for managing registered and discovered workspace projects.
pub struct ProjectService {
    project_repo: Arc<dyn ProjectRepository>,
    discovery: Arc<dyn ProjectDiscoveryProvider>,
    config: AppConfig,
}

impl ProjectService {
    /// Constructs a new `ProjectService`.
    ///
    /// # Args
    /// * `project_repo` - Abstract persistence port for projects.
    /// * `discovery` - Abstract CLI project discovery port.
    /// * `config` - Loaded application configuration.
    ///
    /// # Returns
    /// Initialized `ProjectService`.
    pub fn new(
        project_repo: Arc<dyn ProjectRepository>,
        discovery: Arc<dyn ProjectDiscoveryProvider>,
        config: AppConfig,
    ) -> Self {
        Self {
            project_repo,
            discovery,
            config,
        }
    }

    /// Registers a workspace project, creating the directory on disk if it does not exist.
    ///
    /// # Args
    /// * `name` - Optional human-readable name; derived from directory basename if empty.
    /// * `path` - Filesystem path to the project directory (supports `~/`).
    /// * `default_agent` - Optional default CLI agent; falls back to config default.
    ///
    /// # Returns
    /// Newly persisted `Project`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation`, `DomainError::Filesystem`, or `DomainError::Persistence`.
    pub fn add_project(
        &self,
        name: &str,
        path: &str,
        default_agent: Option<AgentType>,
    ) -> Result<Project, DomainError> {
        let trimmed_path = path.trim();
        if trimmed_path.is_empty() {
            return Err(DomainError::Validation(
                "Project path cannot be empty".to_string(),
            ));
        }

        let resolved = expand_tilde(trimmed_path);
        if !resolved.exists() {
            fs::create_dir_all(&resolved).map_err(|err| {
                DomainError::Filesystem(format!(
                    "Failed to create project directory {}: {err}",
                    resolved.display()
                ))
            })?;
        }

        let final_name = if name.trim().is_empty() {
            resolved
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("project")
                .to_string()
        } else {
            name.trim().to_string()
        };

        let existing = self.project_repo.list()?;
        let project = Project {
            id: Uuid::new_v4().to_string(),
            name: final_name,
            path: resolved.to_string_lossy().into_owned(),
            default_agent: default_agent.unwrap_or(self.config.sessions.default_agent),
            sort_order: existing.len() as i32,
            created_at: Utc::now(),
        };
        self.project_repo.create(&project)
    }

    /// Lists all registered projects.
    ///
    /// # Returns
    /// Ordered vector of `Project` records.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` on query failure.
    pub fn list_projects(&self) -> Result<Vec<Project>, DomainError> {
        self.project_repo.list()
    }

    /// Discovers local projects that already have CLI agent sessions or marker folders.
    ///
    /// # Returns
    /// List of discovered projects.
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` on discovery failure.
    pub fn discover_projects(&self) -> Result<Vec<DiscoveredProject>, DomainError> {
        self.discovery.discover_projects()
    }

    /// Returns the list of supported CLI agents installed on this machine.
    ///
    /// # Returns
    /// Vector of available `AgentType` values.
    pub fn detect_installed_agents(&self) -> Vec<AgentType> {
        self.discovery.detect_installed_agents()
    }

    /// Removes a project and its sessions from AgyWarp, optionally purging CLI session folders.
    /// Never deletes the project's source code directory on disk.
    ///
    /// # Args
    /// * `project_id` - Unique project identifier.
    /// * `purge_cli_sessions` - When true, also removes CLI session metadata directories for this project.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Filesystem`, or `DomainError::Persistence`.
    pub fn delete_project(
        &self,
        project_id: &str,
        purge_cli_sessions: bool,
    ) -> Result<(), DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        if purge_cli_sessions {
            self.discovery.purge_cli_session_dirs(&project.path)?;
        }
        self.project_repo.delete(project_id)
    }
}
