use std::str::FromStr;

use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension, Row};

use crate::domain::enums::{AgentMode, AgentType, EffortLevel, SessionStatus, SessionTagColor};
use crate::domain::errors::DomainError;
use crate::domain::models::{Session, SessionSnapshot};
use crate::domain::ports::repository::SessionRepository;
use crate::infrastructure::persistence::sqlite::connection::SqliteDatabase;

const SELECT_SESSION_COLUMNS: &str =
    "id, project_id, name, agent_type, external_uuid, status, tag_color, pinned, is_empty, model, effort, mode, last_active_at, created_at";

/// SQLite-backed implementation of `SessionRepository`.
#[derive(Clone)]
pub struct SqliteSessionRepository {
    db: SqliteDatabase,
}

impl SqliteSessionRepository {
    /// Creates a new `SqliteSessionRepository` bound to the given database handle.
    ///
    /// # Args
    /// * `db` - Shared `SqliteDatabase` handle.
    ///
    /// # Returns
    /// Initialized repository instance.
    pub fn new(db: SqliteDatabase) -> Self {
        Self { db }
    }

    fn map_row(row: &Row<'_>) -> Result<Session, DomainError> {
        let id: String = row.get(0).map_err(map_sql_err)?;
        let project_id: String = row.get(1).map_err(map_sql_err)?;
        let name: String = row.get(2).map_err(map_sql_err)?;
        let agent_raw: String = row.get(3).map_err(map_sql_err)?;
        let external_uuid: Option<String> = row.get(4).map_err(map_sql_err)?;
        let status_raw: String = row.get(5).map_err(map_sql_err)?;
        let tag_raw: Option<String> = row.get(6).map_err(map_sql_err)?;
        let pinned_int: i64 = row.get(7).map_err(map_sql_err)?;
        let is_empty_int: i64 = row.get(8).map_err(map_sql_err)?;
        let model: Option<String> = row.get(9).map_err(map_sql_err)?;
        let effort_raw: String = row.get(10).map_err(map_sql_err)?;
        let mode_raw: String = row.get(11).map_err(map_sql_err)?;
        let last_active_raw: String = row.get(12).map_err(map_sql_err)?;
        let created_at_raw: String = row.get(13).map_err(map_sql_err)?;

        let agent_type = AgentType::from_str(&agent_raw)?;
        let status = SessionStatus::from_str(&status_raw)?;
        let tag_color = match tag_raw {
            Some(ref val) => Some(SessionTagColor::from_str(val)?),
            None => None,
        };

        Ok(Session {
            id,
            project_id,
            name,
            agent_type,
            external_uuid,
            status,
            tag_color,
            pinned: pinned_int != 0,
            is_empty: is_empty_int != 0,
            model,
            effort: parse_effort(&effort_raw)?,
            mode: parse_mode(&mode_raw)?,
            last_active_at: parse_ts(&last_active_raw)?,
            created_at: parse_ts(&created_at_raw)?,
        })
    }
}

impl SessionRepository for SqliteSessionRepository {
    fn create(&self, session: &Session) -> Result<Session, DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO sessions (
                id, project_id, name, agent_type, external_uuid, status,
                tag_color, pinned, is_empty, model, effort, mode, last_active_at, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                session.id,
                session.project_id,
                session.name,
                session.agent_type.as_str(),
                session.external_uuid,
                session.status.as_str(),
                session.tag_color.map(|c| c.as_str().to_string()),
                i64::from(session.pinned),
                i64::from(session.is_empty),
                session.model,
                session.effort.as_str(),
                session.mode.as_str(),
                session.last_active_at.to_rfc3339(),
                session.created_at.to_rfc3339(),
            ],
        )
        .map_err(map_sql_err)?;
        Ok(session.clone())
    }

    fn list_by_project(&self, project_id: &str) -> Result<Vec<Session>, DomainError> {
        let conn = self.db.lock()?;
        let sql = format!(
            "SELECT {SELECT_SESSION_COLUMNS} FROM sessions
             WHERE project_id = ?1
             ORDER BY pinned DESC, last_active_at DESC"
        );
        let mut stmt = conn.prepare(&sql).map_err(map_sql_err)?;
        let mut rows = stmt.query(params![project_id]).map_err(map_sql_err)?;
        let mut results = Vec::new();
        while let Some(row) = rows.next().map_err(map_sql_err)? {
            results.push(Self::map_row(row)?);
        }
        Ok(results)
    }

    fn list_all(&self) -> Result<Vec<Session>, DomainError> {
        let conn = self.db.lock()?;
        let sql = format!(
            "SELECT {SELECT_SESSION_COLUMNS} FROM sessions ORDER BY last_active_at DESC"
        );
        let mut stmt = conn.prepare(&sql).map_err(map_sql_err)?;
        let mut rows = stmt.query([]).map_err(map_sql_err)?;
        let mut results = Vec::new();
        while let Some(row) = rows.next().map_err(map_sql_err)? {
            results.push(Self::map_row(row)?);
        }
        Ok(results)
    }

    fn get_by_id(&self, session_id: &str) -> Result<Session, DomainError> {
        let conn = self.db.lock()?;
        let sql = format!("SELECT {SELECT_SESSION_COLUMNS} FROM sessions WHERE id = ?1");
        let mut stmt = conn.prepare(&sql).map_err(map_sql_err)?;
        let maybe_row = stmt
            .query_row(params![session_id], |row| Ok(Self::map_row(row)))
            .optional()
            .map_err(map_sql_err)?;

        match maybe_row {
            Some(res) => res,
            None => Err(DomainError::NotFound(format!("Session {session_id}"))),
        }
    }

    fn update(&self, session: &Session) -> Result<Session, DomainError> {
        let conn = self.db.lock()?;
        let affected = conn
            .execute(
                "UPDATE sessions
                 SET name = ?2, external_uuid = ?3, status = ?4, tag_color = ?5,
                     pinned = ?6, is_empty = ?7, model = ?8, effort = ?9, mode = ?10, last_active_at = ?11
                 WHERE id = ?1",
                params![
                    session.id,
                    session.name,
                    session.external_uuid,
                    session.status.as_str(),
                    session.tag_color.map(|c| c.as_str().to_string()),
                    i64::from(session.pinned),
                    i64::from(session.is_empty),
                    session.model,
                    session.effort.as_str(),
                    session.mode.as_str(),
                    session.last_active_at.to_rfc3339(),
                ],
            )
            .map_err(map_sql_err)?;
        if affected == 0 {
            return Err(DomainError::NotFound(format!("Session {}", session.id)));
        }
        Ok(session.clone())
    }

    fn delete(&self, session_id: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute("DELETE FROM sessions WHERE id = ?1", params![session_id])
            .map_err(map_sql_err)?;
        Ok(())
    }

    fn save_snapshot(&self, snapshot: &SessionSnapshot) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO session_snapshots (session_id, scrollback_text, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(session_id) DO UPDATE SET
                scrollback_text = excluded.scrollback_text,
                updated_at = excluded.updated_at",
            params![
                snapshot.session_id,
                snapshot.scrollback_text,
                snapshot.updated_at.to_rfc3339(),
            ],
        )
        .map_err(map_sql_err)?;
        Ok(())
    }

    fn get_snapshot(&self, session_id: &str) -> Result<Option<SessionSnapshot>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT session_id, scrollback_text, updated_at
                 FROM session_snapshots WHERE session_id = ?1",
            )
            .map_err(map_sql_err)?;
        let maybe_row = stmt
            .query_row(params![session_id], |row| {
                let sid: String = row.get(0)?;
                let text: String = row.get(1)?;
                let ts: String = row.get(2)?;
                Ok((sid, text, ts))
            })
            .optional()
            .map_err(map_sql_err)?;

        match maybe_row {
            Some((sid, scrollback_text, ts)) => Ok(Some(SessionSnapshot {
                session_id: sid,
                scrollback_text,
                updated_at: parse_ts(&ts)?,
            })),
            None => Ok(None),
        }
    }
}

fn parse_ts(raw: &str) -> Result<DateTime<Utc>, DomainError> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|err| DomainError::Persistence(format!("Invalid timestamp: {err}")))
}

fn parse_effort(raw: &str) -> Result<EffortLevel, DomainError> {
    match raw {
        "low" => Ok(EffortLevel::Low),
        "medium" => Ok(EffortLevel::Medium),
        "high" => Ok(EffortLevel::High),
        "xhigh" => Ok(EffortLevel::Xhigh),
        "max" => Ok(EffortLevel::Max),
        other => Err(DomainError::Validation(format!("Unknown effort level: {other}"))),
    }
}

fn parse_mode(raw: &str) -> Result<AgentMode, DomainError> {
    match raw {
        "auto" => Ok(AgentMode::Auto),
        "plan" => Ok(AgentMode::Plan),
        "accept-edits" => Ok(AgentMode::AcceptEdits),
        other => Err(DomainError::Validation(format!("Unknown agent mode: {other}"))),
    }
}

fn map_sql_err(err: rusqlite::Error) -> DomainError {
    DomainError::Persistence(format!("SQLite error: {err}"))
}
