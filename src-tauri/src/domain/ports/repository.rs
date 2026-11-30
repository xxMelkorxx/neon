use crate::domain::errors::DomainError;
use crate::domain::models::{Project, Session, SessionSnapshot};

/// Abstract persistence port for workspace projects.
pub trait ProjectRepository: Send + Sync {
    /// Persists a newly created project.
    ///
    /// # Args
    /// * `project` - Project entity to store.
    ///
    /// # Returns
    /// Stored `Project` entity.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if storage fails.
    fn create(&self, project: &Project) -> Result<Project, DomainError>;

    /// Lists all registered projects ordered by `sort_order` and creation time.
    ///
    /// # Returns
    /// Vector of all stored projects.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if query execution fails.
    fn list(&self) -> Result<Vec<Project>, DomainError>;

    /// Retrieves a single project by its identifier.
    ///
    /// # Args
    /// * `project_id` - Unique project identifier.
    ///
    /// # Returns
    /// Matching `Project` entity.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` if no matching project exists.
    fn get_by_id(&self, project_id: &str) -> Result<Project, DomainError>;

    /// Removes a project and its associated sessions from persistence.
    ///
    /// # Args
    /// * `project_id` - Unique project identifier.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Persistence`.
    fn delete(&self, project_id: &str) -> Result<(), DomainError>;
}

/// Abstract persistence port for sessions and hibernation snapshots.
pub trait SessionRepository: Send + Sync {
    /// Persists a newly created session.
    ///
    /// # Args
    /// * `session` - Session entity to store.
    ///
    /// # Returns
    /// Stored `Session` entity.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if storage fails.
    fn create(&self, session: &Session) -> Result<Session, DomainError>;

    /// Lists all sessions belonging to a project.
    ///
    /// # Args
    /// * `project_id` - Parent project identifier.
    ///
    /// # Returns
    /// Vector of sessions ordered by recency.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if query execution fails.
    fn list_by_project(&self, project_id: &str) -> Result<Vec<Session>, DomainError>;

    /// Lists all sessions across all projects.
    ///
    /// # Returns
    /// Vector of all sessions.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if query execution fails.
    fn list_all(&self) -> Result<Vec<Session>, DomainError>;

    /// Retrieves a single session by identifier.
    ///
    /// # Args
    /// * `session_id` - Unique session identifier.
    ///
    /// # Returns
    /// Matching `Session`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` if absent.
    fn get_by_id(&self, session_id: &str) -> Result<Session, DomainError>;

    /// Updates mutable fields of an existing session.
    ///
    /// # Args
    /// * `session` - Updated session entity.
    ///
    /// # Returns
    /// Updated `Session`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Persistence`.
    fn update(&self, session: &Session) -> Result<Session, DomainError>;

    /// Permanently deletes a session and its snapshot.
    ///
    /// # Args
    /// * `session_id` - Unique session identifier.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if deletion fails.
    fn delete(&self, session_id: &str) -> Result<(), DomainError>;

    /// Saves or replaces the hibernation scrollback snapshot for a session.
    ///
    /// # Args
    /// * `snapshot` - Scrollback snapshot payload.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if storage fails.
    fn save_snapshot(&self, snapshot: &SessionSnapshot) -> Result<(), DomainError>;

    /// Retrieves the saved hibernation snapshot for a session if present.
    ///
    /// # Args
    /// * `session_id` - Unique session identifier.
    ///
    /// # Returns
    /// `Some(SessionSnapshot)` if stored, otherwise `None`.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` on query failure.
    fn get_snapshot(&self, session_id: &str) -> Result<Option<SessionSnapshot>, DomainError>;
}
