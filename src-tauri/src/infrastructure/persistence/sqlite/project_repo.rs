use std::str::FromStr;

use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension, Row};

use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::models::Project;
use crate::domain::ports::repository::ProjectRepository;
use crate::infrastructure::persistence::sqlite::connection::SqliteDatabase;

/// SQLite-backed implementation of `ProjectRepository`.
#[derive(Clone)]
pub struct SqliteProjectRepository {
    db: SqliteDatabase,
}

impl SqliteProjectRepository {
    /// Creates a new `SqliteProjectRepository` bound to the given database handle.
    ///
    /// # Args
    /// * `db` - Shared `SqliteDatabase` handle.
    ///
    /// # Returns
    /// Initialized repository instance.
    pub fn new(db: SqliteDatabase) -> Self {
        Self { db }
    }

    fn map_row(row: &Row<'_>) -> Result<Project, DomainError> {
        let id: String = row.get(0).map_err(map_sql_err)?;
        let name: String = row.get(1).map_err(map_sql_err)?;
        let path: String = row.get(2).map_err(map_sql_err)?;
        let default_agent_raw: String = row.get(3).map_err(map_sql_err)?;
        let sort_order: i32 = row.get(4).map_err(map_sql_err)?;
        let created_at_raw: String = row.get(5).map_err(map_sql_err)?;

        let default_agent = AgentType::from_str(&default_agent_raw)?;
        let created_at = DateTime::parse_from_rfc3339(&created_at_raw)
            .map(|dt| dt.with_timezone(&Utc))
            .map_err(|err| DomainError::Persistence(format!("Invalid project timestamp: {err}")))?;

        Ok(Project {
            id,
            name,
            path,
            default_agent,
            sort_order,
            created_at,
        })
    }
}

impl ProjectRepository for SqliteProjectRepository {
    fn create(&self, project: &Project) -> Result<Project, DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "INSERT INTO projects (id, name, path, default_agent, sort_order, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                project.id,
                project.name,
                project.path,
                project.default_agent.as_str(),
                project.sort_order,
                project.created_at.to_rfc3339(),
            ],
        )
        .map_err(map_sql_err)?;
        Ok(project.clone())
    }

    fn list(&self) -> Result<Vec<Project>, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, path, default_agent, sort_order, created_at
                 FROM projects
                 ORDER BY sort_order ASC, created_at ASC",
            )
            .map_err(map_sql_err)?;
        let mut rows = stmt.query([]).map_err(map_sql_err)?;
        let mut results = Vec::new();
        while let Some(row) = rows.next().map_err(map_sql_err)? {
            results.push(Self::map_row(row)?);
        }
        Ok(results)
    }

    fn get_by_id(&self, project_id: &str) -> Result<Project, DomainError> {
        let conn = self.db.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, path, default_agent, sort_order, created_at
                 FROM projects WHERE id = ?1",
            )
            .map_err(map_sql_err)?;
        let maybe_row = stmt
            .query_row(params![project_id], |row| Ok(Self::map_row(row)))
            .optional()
            .map_err(map_sql_err)?;

        match maybe_row {
            Some(project_res) => project_res,
            None => Err(DomainError::NotFound(format!("Project {project_id}"))),
        }
    }

    fn delete(&self, project_id: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let affected = conn
            .execute("DELETE FROM projects WHERE id = ?1", params![project_id])
            .map_err(map_sql_err)?;
        if affected == 0 {
            return Err(DomainError::NotFound(format!("Project {project_id}")));
        }
        Ok(())
    }
}

fn map_sql_err(err: rusqlite::Error) -> DomainError {
    DomainError::Persistence(format!("SQLite error: {err}"))
}
