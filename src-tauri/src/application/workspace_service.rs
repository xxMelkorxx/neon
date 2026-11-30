use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::{FileEntry, GitStatusSummary};
use crate::domain::ports::agent::AgentAdapter;
use crate::domain::ports::filesystem::FileSystemProvider;
use crate::domain::ports::git::GitProvider;
use crate::domain::ports::repository::{ProjectRepository, SessionRepository};

const MAX_PREVIEW_BYTES: usize = 524_288;
const DEFAULT_COMMIT_LIMIT: usize = 25;

/// Application use-case service for Project/Brain file browsing, editing, and Git operations.
pub struct WorkspaceService {
    project_repo: Arc<dyn ProjectRepository>,
    session_repo: Arc<dyn SessionRepository>,
    fs_provider: Arc<dyn FileSystemProvider>,
    git_provider: Arc<dyn GitProvider>,
    adapters: HashMap<AgentType, Arc<dyn AgentAdapter>>,
}

impl WorkspaceService {
    /// Constructs a new `WorkspaceService` from abstract domain ports.
    ///
    /// # Args
    /// * `project_repo` - Project repository port.
    /// * `session_repo` - Session repository port.
    /// * `fs_provider` - Filesystem provider port.
    /// * `git_provider` - Git operations provider port.
    /// * `adapters` - CLI agent adapters for resolving session storage directories.
    ///
    /// # Returns
    /// Initialized `WorkspaceService`.
    pub fn new(
        project_repo: Arc<dyn ProjectRepository>,
        session_repo: Arc<dyn SessionRepository>,
        fs_provider: Arc<dyn FileSystemProvider>,
        git_provider: Arc<dyn GitProvider>,
        adapters: HashMap<AgentType, Arc<dyn AgentAdapter>>,
    ) -> Self {
        Self {
            project_repo,
            session_repo,
            fs_provider,
            git_provider,
            adapters,
        }
    }

    /// Lists files and subdirectories inside a project folder.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `relative_dir` - Relative subdirectory path (empty for project root).
    ///
    /// # Returns
    /// Sorted list of `FileEntry` items.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn list_project_files(
        &self,
        project_id: &str,
        relative_dir: &str,
    ) -> Result<Vec<FileEntry>, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.fs_provider
            .list_directory(Path::new(&project.path), Path::new(relative_dir), true)
    }

    /// Reads a file within a project directory.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `relative_path` - Relative file path inside the project.
    ///
    /// # Returns
    /// UTF-8 file contents.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn read_project_file(
        &self,
        project_id: &str,
        relative_path: &str,
    ) -> Result<String, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.fs_provider.read_file(
            Path::new(&project.path),
            Path::new(relative_path),
            MAX_PREVIEW_BYTES,
        )
    }

    /// Writes updated content to a file within a project directory.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `relative_path` - Relative file path inside the project.
    /// * `content` - New file content.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn write_project_file(
        &self,
        project_id: &str,
        relative_path: &str,
        content: &str,
    ) -> Result<(), DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.fs_provider
            .write_file(Path::new(&project.path), Path::new(relative_path), content)
    }

    /// Renames a file or directory within a registered project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `relative_path` - Existing relative path inside the project.
    /// * `new_name` - New entry name.
    ///
    /// # Returns
    /// New relative path inside the project.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn rename_project_entry(
        &self,
        project_id: &str,
        relative_path: &str,
        new_name: &str,
    ) -> Result<String, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.fs_provider
            .rename_entry(Path::new(&project.path), Path::new(relative_path), new_name)
    }

    /// Deletes a file or directory within a registered project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `relative_path` - Relative path inside the project.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn delete_project_entry(
        &self,
        project_id: &str,
        relative_path: &str,
    ) -> Result<(), DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.fs_provider
            .delete_entry(Path::new(&project.path), Path::new(relative_path))
    }

    /// Reveals a project file or directory in the host OS file manager.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `relative_path` - Relative path inside the project.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn reveal_project_entry(
        &self,
        project_id: &str,
        relative_path: &str,
    ) -> Result<(), DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.fs_provider
            .reveal_in_file_manager(Path::new(&project.path), Path::new(relative_path))
    }

    /// Lists files inside a session's Brain/Scratch storage directory.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `relative_dir` - Relative subdirectory inside the session storage root.
    ///
    /// # Returns
    /// Sorted list of `FileEntry` items (empty if the session has no storage directory on disk).
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Filesystem`.
    pub fn list_brain_files(
        &self,
        session_id: &str,
        relative_dir: &str,
    ) -> Result<Vec<FileEntry>, DomainError> {
        let Some(root) = self.resolve_session_storage_root(session_id)? else {
            return Ok(Vec::new());
        };
        if !root.is_dir() {
            return Ok(Vec::new());
        }
        self.fs_provider
            .list_directory(&root, Path::new(relative_dir), false)
    }

    /// Reads a file from a session's Brain/Scratch storage directory.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `relative_path` - Relative path inside session storage.
    ///
    /// # Returns
    /// UTF-8 file contents.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn read_brain_file(
        &self,
        session_id: &str,
        relative_path: &str,
    ) -> Result<String, DomainError> {
        let root = self.require_session_storage_root(session_id)?;
        self.fs_provider
            .read_file(&root, Path::new(relative_path), MAX_PREVIEW_BYTES)
    }

    /// Writes updated content to a file in a session's Brain/Scratch storage directory.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `relative_path` - Relative path inside session storage.
    /// * `content` - New UTF-8 content.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn write_brain_file(
        &self,
        session_id: &str,
        relative_path: &str,
        content: &str,
    ) -> Result<(), DomainError> {
        let root = self.require_session_storage_root(session_id)?;
        self.fs_provider
            .write_file(&root, Path::new(relative_path), content)
    }

    /// Deletes a file or folder strictly inside a session's Brain/Scratch storage directory.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `relative_path` - Relative path to delete.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn delete_brain_entry(
        &self,
        session_id: &str,
        relative_path: &str,
    ) -> Result<(), DomainError> {
        let root = self.require_session_storage_root(session_id)?;
        self.fs_provider
            .delete_entry(&root, Path::new(relative_path))
    }

    /// Renames a file or directory inside a session's Brain/Scratch storage directory.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `relative_path` - Existing relative path.
    /// * `new_name` - New entry name.
    ///
    /// # Returns
    /// New relative path inside session storage.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn rename_brain_entry(
        &self,
        session_id: &str,
        relative_path: &str,
        new_name: &str,
    ) -> Result<String, DomainError> {
        let root = self.require_session_storage_root(session_id)?;
        self.fs_provider
            .rename_entry(&root, Path::new(relative_path), new_name)
    }

    /// Reveals a Brain/Scratch file or directory in the host OS file manager.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `relative_path` - Relative path inside session storage.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn reveal_brain_entry(
        &self,
        session_id: &str,
        relative_path: &str,
    ) -> Result<(), DomainError> {
        let root = self.require_session_storage_root(session_id)?;
        self.fs_provider
            .reveal_in_file_manager(&root, Path::new(relative_path))
    }

    /// Fetches Git branches and recent commits for a registered project.
    ///
    /// # Args
    /// * `project_id` - Target project identifier.
    ///
    /// # Returns
    /// `GitStatusSummary`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Filesystem`.
    pub fn git_status(&self, project_id: &str) -> Result<GitStatusSummary, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.git_provider
            .get_status(Path::new(&project.path), DEFAULT_COMMIT_LIMIT)
    }

    /// Checks out an existing Git branch in a registered project.
    ///
    /// # Args
    /// * `project_id` - Target project identifier.
    /// * `branch_name` - Existing branch name.
    ///
    /// # Returns
    /// Updated `GitStatusSummary`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn git_checkout(
        &self,
        project_id: &str,
        branch_name: &str,
    ) -> Result<GitStatusSummary, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.git_provider
            .checkout_branch(Path::new(&project.path), branch_name)?;
        self.git_provider
            .get_status(Path::new(&project.path), DEFAULT_COMMIT_LIMIT)
    }

    /// Creates and checks out a new Git branch in a registered project.
    ///
    /// # Args
    /// * `project_id` - Target project identifier.
    /// * `branch_name` - New branch name.
    ///
    /// # Returns
    /// Updated `GitStatusSummary`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, or `DomainError::Filesystem`.
    pub fn git_create_branch(
        &self,
        project_id: &str,
        branch_name: &str,
    ) -> Result<GitStatusSummary, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        self.git_provider
            .create_branch(Path::new(&project.path), branch_name)?;
        self.git_provider
            .get_status(Path::new(&project.path), DEFAULT_COMMIT_LIMIT)
    }

    fn resolve_session_storage_root(
        &self,
        session_id: &str,
    ) -> Result<Option<PathBuf>, DomainError> {
        let session = self.session_repo.get_by_id(session_id)?;
        let Some(ref ext_uuid) = session.external_uuid else {
            return Ok(None);
        };
        if let Some(adapter) = self.adapters.get(&session.agent_type) {
            if let Some(dir) = adapter.session_storage_dir(ext_uuid) {
                return Ok(Some(dir));
            }
        }
        // Fallback for Claude/Qwen per-session folders inside ~/.claude/projects or ~/.qwen/projects.
        if matches!(session.agent_type, AgentType::Claude | AgentType::Qwen) {
            let project = self.project_repo.get_by_id(&session.project_id)?;
            if let Some(home) = dirs::home_dir() {
                let encoded: String = project
                    .path
                    .chars()
                    .map(|c| if matches!(c, '/' | '.' | '_' | ' ') { '-' } else { c })
                    .collect();
                let rel = match session.agent_type {
                    AgentType::Claude => ".claude/projects",
                    AgentType::Qwen => ".qwen/projects",
                    _ => return Ok(None),
                };
                return Ok(Some(home.join(rel).join(encoded).join(ext_uuid)));
            }
        }
        Ok(None)
    }

    fn require_session_storage_root(&self, session_id: &str) -> Result<PathBuf, DomainError> {
        self.resolve_session_storage_root(session_id)?
            .ok_or_else(|| DomainError::NotFound("Session storage directory".to_string()))
    }
}
