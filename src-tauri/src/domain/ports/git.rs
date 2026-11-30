use std::path::Path;

use crate::domain::errors::DomainError;
use crate::domain::models::GitStatusSummary;

/// Abstract Git operations port decoupled from CLI or libgit2 implementations.
pub trait GitProvider: Send + Sync {
    /// Reads current branch, local branches, and recent commit history for `repo_path`.
    ///
    /// # Args
    /// * `repo_path` - Workspace directory path.
    /// * `commit_limit` - Maximum number of recent commits to return.
    ///
    /// # Returns
    /// `GitStatusSummary` (`is_repo: false` when not a Git repository).
    ///
    /// # Errors
    /// Returns `DomainError::Filesystem` if invoking Git fails unexpectedly.
    fn get_status(
        &self,
        repo_path: &Path,
        commit_limit: usize,
    ) -> Result<GitStatusSummary, DomainError>;

    /// Switches the repository HEAD to an existing local branch.
    ///
    /// # Args
    /// * `repo_path` - Repository directory path.
    /// * `branch_name` - Existing local branch name.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn checkout_branch(&self, repo_path: &Path, branch_name: &str) -> Result<(), DomainError>;

    /// Creates and checks out a new local Git branch from HEAD.
    ///
    /// # Args
    /// * `repo_path` - Repository directory path.
    /// * `branch_name` - New branch name.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn create_branch(&self, repo_path: &Path, branch_name: &str) -> Result<(), DomainError>;
}
