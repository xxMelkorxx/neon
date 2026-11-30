use crate::domain::enums::IssueTrackerKind;
use crate::domain::errors::DomainError;
use crate::domain::models::{IssueFilter, TrackerConfigInput, TrackerConfigView, TrackerIssue};

/// Provider-agnostic port for external issue trackers (Jira, Linear, GitHub Issues),
/// scoped per registered AgyWarp project.
pub trait IssueTrackerProvider: Send + Sync {
    /// Returns the configured tracker provider kind for a project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// `IssueTrackerKind` variant.
    fn provider_kind(&self, project_id: &str) -> IssueTrackerKind;

    /// Returns whether credentials and endpoint settings are configured for a project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// `true` when ready to query live issues.
    fn is_configured(&self, project_id: &str) -> bool;

    /// Returns a sanitized view of a project's tracker configuration.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// `TrackerConfigView` without raw secret tokens.
    fn get_config(&self, project_id: &str) -> TrackerConfigView;

    /// Updates and persists a project's tracker configuration and credentials locally.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `input` - New tracker configuration payload.
    ///
    /// # Returns
    /// Updated sanitized `TrackerConfigView`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn update_config(
        &self,
        project_id: &str,
        input: TrackerConfigInput,
    ) -> Result<TrackerConfigView, DomainError>;

    /// Lists issues matching the given filter for a specific project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `filter` - Optional search, status, assignee, issue type, release, and epic filters.
    ///
    /// # Returns
    /// List of normalized `TrackerIssue` items.
    ///
    /// # Errors
    /// Returns `DomainError::Integration` on network or authentication failure.
    fn list_issues(
        &self,
        project_id: &str,
        filter: &IssueFilter,
    ) -> Result<Vec<TrackerIssue>, DomainError>;

    /// Fetches available statuses and releases (fixVersions) for a project's tracker.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    ///
    /// # Returns
    /// Tuple of `(statuses, releases)`.
    fn list_filter_options(&self, project_id: &str) -> (Vec<String>, Vec<String>);

    /// Fetches a single issue by its key for a project.
    ///
    /// # Args
    /// * `project_id` - Registered project identifier.
    /// * `key` - Issue key such as `"PROJ-123"`.
    ///
    /// # Returns
    /// Normalized `TrackerIssue`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Integration`.
    fn get_issue(&self, project_id: &str, key: &str) -> Result<TrackerIssue, DomainError>;
}
