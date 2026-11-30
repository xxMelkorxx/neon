use std::sync::Arc;

use crate::domain::errors::DomainError;
use crate::domain::models::CommandSpec;

/// Callback invoked when raw UTF-8/byte output arrives from a PTY stream.
pub type PtyOutputCallback = Arc<dyn Fn(String, String) + Send + Sync>;

/// Callback invoked when a PTY child process exits.
pub type PtyExitCallback = Arc<dyn Fn(String, Option<u32>) + Send + Sync>;

/// Abstract pseudo-terminal lifecycle port decoupled from `portable-pty`.
pub trait PtyProvider: Send + Sync {
    /// Spawns a new PTY child process for the given session.
    ///
    /// # Args
    /// * `session_id` - Session identifier owning the PTY.
    /// * `spec` - Command, arguments, working directory, and environment.
    /// * `cols` - Initial terminal width in columns.
    /// * `rows` - Initial terminal height in rows.
    /// * `on_output` - Callback invoked with `(session_id, chunk)` when data arrives.
    /// * `on_exit` - Callback invoked with `(session_id, exit_code)` upon process termination.
    ///
    /// # Returns
    /// Process identifier (PID) if exposed by the platform.
    ///
    /// # Errors
    /// Returns `DomainError::Pty` if spawning fails.
    fn spawn(
        &self,
        session_id: &str,
        spec: &CommandSpec,
        cols: u16,
        rows: u16,
        on_output: PtyOutputCallback,
        on_exit: PtyExitCallback,
    ) -> Result<Option<u32>, DomainError>;

    /// Writes input bytes to an active PTY's standard input.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `data` - UTF-8 string payload to write.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` if no PTY is active or `DomainError::Pty` on I/O error.
    fn write(&self, session_id: &str, data: &str) -> Result<(), DomainError>;

    /// Resizes an active PTY window.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `cols` - New column count.
    /// * `rows` - New row count.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Pty`.
    fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), DomainError>;

    /// Terminates and removes an active PTY process.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    ///
    /// # Returns
    /// Unit on success (idempotent if already terminated).
    ///
    /// # Errors
    /// Returns `DomainError::Pty` if termination fails unexpectedly.
    fn kill(&self, session_id: &str) -> Result<(), DomainError>;

    /// Returns the OS process identifier for an active session PTY.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    ///
    /// # Returns
    /// `Some(pid)` if active, otherwise `None`.
    fn get_pid(&self, session_id: &str) -> Option<u32>;
}
