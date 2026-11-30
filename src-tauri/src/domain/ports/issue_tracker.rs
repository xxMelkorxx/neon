use crate::domain::errors::DomainError;
use crate::domain::models::TrackerIssue;

/// Provider-agnostic port for external issue trackers (Jira, Linear, GitHub Issues).
pub trait IssueTrackerProvider: Send + Sync {
    /// Lists issues matching an optional query or project filter.
    ///
    /// # Args
    /// * `query` - Optional provider-specific filter string.
    ///
    /// # Returns
    /// List of normalized `TrackerIssue` items.
    ///
    /// # Errors
    /// Returns `DomainError::Integration` on network or authentication failure.
    fn list_issues(&self, query: Option<&str>) -> Result<Vec<TrackerIssue>, DomainError>;

    /// Fetches a single issue by its key.
    ///
    /// # Args
    /// * `key` - Issue key such as `"PROJ-123"`.
    ///
    /// # Returns
    /// Normalized `TrackerIssue`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Integration`.
    fn get_issue(&self, key: &str) -> Result<TrackerIssue, DomainError>;
}
