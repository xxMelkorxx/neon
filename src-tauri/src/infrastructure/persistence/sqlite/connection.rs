use std::path::Path;
use std::sync::{Arc, Mutex};

use rusqlite::Connection;

use crate::domain::errors::DomainError;

const SCHEMA_SQL: &str = r#"
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    default_agent TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    agent_type TEXT NOT NULL,
    external_uuid TEXT,
    status TEXT NOT NULL,
    tag_color TEXT,
    pinned INTEGER NOT NULL DEFAULT 0,
    is_empty INTEGER NOT NULL DEFAULT 0,
    model TEXT,
    effort TEXT NOT NULL,
    mode TEXT NOT NULL,
    last_active_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS session_snapshots (
    session_id TEXT PRIMARY KEY,
    scrollback_text TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
"#;

/// Shared thread-safe handle to a SQLite connection.
#[derive(Clone)]
pub struct SqliteDatabase {
    conn: Arc<Mutex<Connection>>,
}

impl SqliteDatabase {
    /// Opens or creates a SQLite database at `path` and applies schema migrations.
    ///
    /// # Args
    /// * `path` - Filesystem path to the `.db` file.
    ///
    /// # Returns
    /// Initialized `SqliteDatabase` handle.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if opening or migrating fails.
    pub fn open(path: &Path) -> Result<Self, DomainError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| {
                DomainError::Persistence(format!("Failed to create DB directory: {err}"))
            })?;
        }
        let conn = Connection::open(path)
            .map_err(|err| DomainError::Persistence(format!("Failed to open SQLite DB: {err}")))?;
        Self::init(conn)
    }

    /// Opens an in-memory SQLite database initialized with the application schema.
    ///
    /// # Returns
    /// Initialized in-memory `SqliteDatabase`.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if initialization fails.
    pub fn open_in_memory() -> Result<Self, DomainError> {
        let conn = Connection::open_in_memory().map_err(|err| {
            DomainError::Persistence(format!("Failed to open in-memory SQLite DB: {err}"))
        })?;
        Self::init(conn)
    }

    /// Acquires the inner mutex-guarded SQLite connection.
    ///
    /// # Returns
    /// Mutex guard referencing the `Connection`.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` if the lock is poisoned.
    pub fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, DomainError> {
        self.conn
            .lock()
            .map_err(|_| DomainError::Persistence("SQLite connection lock poisoned".to_string()))
    }

    fn init(conn: Connection) -> Result<Self, DomainError> {
        conn.execute_batch(SCHEMA_SQL).map_err(|err| {
            DomainError::Persistence(format!("Failed to initialize SQLite schema: {err}"))
        })?;
        // Safe idempotent migration for databases created before `is_empty` existed.
        let _ = conn.execute(
            "ALTER TABLE sessions ADD COLUMN is_empty INTEGER NOT NULL DEFAULT 0",
            [],
        );
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }
}
