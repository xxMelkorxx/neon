use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::{Duration, Utc};
use uuid::Uuid;

use crate::config::schema::AppConfig;
use crate::domain::enums::{AgentMode, AgentType, EffortLevel, SessionStatus, SessionTagColor};
use crate::domain::errors::DomainError;
use crate::domain::models::{Session, SessionMetrics, SessionSnapshot, MAX_SESSION_NAME_LEN};
use crate::domain::ports::agent::AgentAdapter;
use crate::domain::ports::discovery::ProjectDiscoveryProvider;
use crate::domain::ports::monitor::ResourceMonitor;
use crate::domain::ports::pty::{PtyExitCallback, PtyOutputCallback, PtyProvider};
use crate::domain::ports::repository::{ProjectRepository, SessionRepository};
use crate::utils::path::{is_safe_path_segment, truncate_tail_utf8};

const ATTACHMENTS_DIR_NAME: &str = "neon-attachments";

/// Application use-case service orchestrating session lifecycle, discovery sync, PTY, and hibernation.
pub struct SessionService {
    project_repo: Arc<dyn ProjectRepository>,
    session_repo: Arc<dyn SessionRepository>,
    pty_provider: Arc<dyn PtyProvider>,
    adapters: HashMap<AgentType, Arc<dyn AgentAdapter>>,
    discovery: Arc<dyn ProjectDiscoveryProvider>,
    monitor: Arc<dyn ResourceMonitor>,
    config: AppConfig,
}

impl SessionService {
    /// Constructs a new `SessionService` from abstract domain ports.
    ///
    /// # Args
    /// * `project_repo` - Project repository port.
    /// * `session_repo` - Session repository port.
    /// * `pty_provider` - PTY lifecycle provider port.
    /// * `adapters` - Registered CLI agent adapters keyed by `AgentType`.
    /// * `discovery` - On-disk CLI session discovery port.
    /// * `monitor` - System resource monitoring port.
    /// * `config` - Loaded application configuration.
    ///
    /// # Returns
    /// Initialized `SessionService`.
    pub fn new(
        project_repo: Arc<dyn ProjectRepository>,
        session_repo: Arc<dyn SessionRepository>,
        pty_provider: Arc<dyn PtyProvider>,
        adapters: HashMap<AgentType, Arc<dyn AgentAdapter>>,
        discovery: Arc<dyn ProjectDiscoveryProvider>,
        monitor: Arc<dyn ResourceMonitor>,
        config: AppConfig,
    ) -> Self {
        Self {
            project_repo,
            session_repo,
            pty_provider,
            adapters,
            discovery,
            monitor,
            config,
        }
    }

    /// Creates a new session record and spawns its backing PTY process.
    ///
    /// # Args
    /// * `project_id` - Owning project identifier.
    /// * `name` - Human-readable session name.
    /// * `agent_type` - CLI runtime to launch.
    /// * `cols` - Initial terminal width in columns.
    /// * `rows` - Initial terminal height in rows.
    /// * `on_output` - Callback for PTY stdout chunks.
    /// * `on_exit` - Callback for PTY process exit.
    ///
    /// # Returns
    /// Newly created and active `Session`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Validation`, `DomainError::Adapter`, or `DomainError::Pty`.
    #[allow(clippy::too_many_arguments)]
    pub fn create_and_spawn(
        &self,
        project_id: &str,
        name: &str,
        agent_type: AgentType,
        cols: u16,
        rows: u16,
        on_output: PtyOutputCallback,
        on_exit: PtyExitCallback,
    ) -> Result<Session, DomainError> {
        let trimmed_name = name.trim();
        if trimmed_name.is_empty() {
            return Err(DomainError::Validation(
                "Session name cannot be empty".to_string(),
            ));
        }
        if trimmed_name.chars().count() > MAX_SESSION_NAME_LEN {
            return Err(DomainError::Validation(format!(
                "Session name cannot exceed {MAX_SESSION_NAME_LEN} characters"
            )));
        }

        let project = self.project_repo.get_by_id(project_id)?;
        let adapter = self.resolve_adapter(agent_type)?;
        let profile = self.config.agent_profile(agent_type);
        let now = Utc::now();

        let session = Session {
            id: Uuid::new_v4().to_string(),
            project_id: project.id.clone(),
            name: trimmed_name.to_string(),
            agent_type,
            external_uuid: None,
            status: SessionStatus::Active,
            tag_color: None,
            pinned: false,
            is_empty: false,
            model: if profile.default_model.is_empty() {
                None
            } else {
                Some(profile.default_model)
            },
            effort: profile.default_effort,
            mode: profile.default_mode,
            last_active_at: now,
            created_at: now,
        };

        let saved = self.session_repo.create(&session)?;
        let cmd = match adapter.build_spawn_command(Path::new(&project.path), &saved) {
            Ok(cmd) => cmd,
            Err(err) => {
                let _ = self.session_repo.delete(&saved.id);
                return Err(err);
            }
        };
        if let Err(err) = self
            .pty_provider
            .spawn(&saved.id, &cmd, cols, rows, on_output, on_exit)
        {
            let _ = self.session_repo.delete(&saved.id);
            return Err(err);
        }

        Ok(saved)
    }

    /// Syncs on-disk CLI sessions for a project into SQLite (as sleeping sessions) and lists all sessions.
    ///
    /// # Args
    /// * `project_id` - Target project identifier.
    ///
    /// # Returns
    /// Ordered vector of sessions including newly discovered CLI sessions.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Persistence`.
    pub fn list_by_project(&self, project_id: &str) -> Result<Vec<Session>, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        let existing = self.session_repo.list_by_project(project_id)?;

        let mut known_by_uuid: HashMap<(AgentType, String), Session> = existing
            .into_iter()
            .filter_map(|s| s.external_uuid.clone().map(|u| ((s.agent_type, u), s)))
            .collect();

        if let Ok(discovered) = self.discovery.discover_project_sessions(&project.path) {
            for item in discovered {
                let raw_name = item
                    .title
                    .as_deref()
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                    .unwrap_or(&item.external_uuid);
                let display_name: String = raw_name.chars().take(MAX_SESSION_NAME_LEN).collect();

                if let Some(mut existing_sess) =
                    known_by_uuid.remove(&(item.agent_type, item.external_uuid.clone()))
                {
                    // Upgrade auto-imported UUID-only names once a human-readable title is available.
                    if existing_sess.name == item.external_uuid && display_name != item.external_uuid {
                        existing_sess.name = display_name;
                        let _ = self.session_repo.update(&existing_sess);
                    }
                    continue;
                }

                let profile = self.config.agent_profile(item.agent_type);
                let imported = Session {
                    id: Uuid::new_v4().to_string(),
                    project_id: project.id.clone(),
                    name: display_name,
                    agent_type: item.agent_type,
                    external_uuid: Some(item.external_uuid),
                    status: SessionStatus::Sleeping,
                    tag_color: None,
                    pinned: false,
                    is_empty: item.is_empty,
                    model: if profile.default_model.is_empty() {
                        None
                    } else {
                        Some(profile.default_model)
                    },
                    effort: profile.default_effort,
                    mode: profile.default_mode,
                    last_active_at: item.modified_at,
                    created_at: item.modified_at,
                };
                let _ = self.session_repo.create(&imported);
            }
        }

        self.session_repo.list_by_project(project_id)
    }

    /// Permanently deletes a single session from SQLite and removes its CLI files on disk.
    ///
    /// # Args
    /// * `session_id` - Unique session identifier.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Pty`, `DomainError::Filesystem`, or `DomainError::Persistence`.
    pub fn delete_session(&self, session_id: &str) -> Result<(), DomainError> {
        let session = self.session_repo.get_by_id(session_id)?;
        let _ = self.pty_provider.kill(&session.id);

        if let Some(ref ext_uuid) = session.external_uuid {
            if let Ok(project) = self.project_repo.get_by_id(&session.project_id) {
                self.discovery
                    .delete_cli_session(&project.path, session.agent_type, ext_uuid)?;
            }
        }

        self.session_repo.delete(&session.id)
    }

    /// Permanently deletes all empty sessions belonging to a project (both DB and CLI disk files).
    ///
    /// # Args
    /// * `project_id` - Target project identifier.
    ///
    /// # Returns
    /// Number of deleted empty sessions.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` or `DomainError::Filesystem`.
    pub fn delete_empty_sessions(&self, project_id: &str) -> Result<usize, DomainError> {
        let sessions = self.session_repo.list_by_project(project_id)?;
        let mut deleted = 0usize;
        for session in sessions {
            if session.is_empty {
                self.delete_session(&session.id)?;
                deleted += 1;
            }
        }
        Ok(deleted)
    }

    /// Hibernates an active session by saving its scrollback snapshot and terminating its PTY.
    ///
    /// # Args
    /// * `session_id` - Session identifier to hibernate.
    /// * `scrollback_text` - Recent terminal output captured by the frontend.
    ///
    /// # Returns
    /// Updated `Session` in `SessionStatus::Sleeping`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Pty`, or `DomainError::Persistence`.
    pub fn sleep_session(
        &self,
        session_id: &str,
        scrollback_text: &str,
    ) -> Result<Session, DomainError> {
        let mut session = self.session_repo.get_by_id(session_id)?;
        let trimmed_snapshot =
            truncate_tail_utf8(scrollback_text, self.config.sessions.snapshot_max_bytes);
        let snapshot = SessionSnapshot {
            session_id: session.id.clone(),
            scrollback_text: trimmed_snapshot,
            updated_at: Utc::now(),
        };
        self.session_repo.save_snapshot(&snapshot)?;
        self.pty_provider.kill(&session.id)?;

        session.status = SessionStatus::Sleeping;
        session.last_active_at = Utc::now();
        self.session_repo.update(&session)
    }

    /// Wakes a sleeping session by spawning its resume command via its adapter.
    ///
    /// # Args
    /// * `session_id` - Session identifier to wake.
    /// * `cols` - Terminal column count.
    /// * `rows` - Terminal row count.
    /// * `on_output` - Callback for PTY stdout chunks.
    /// * `on_exit` - Callback for PTY process exit.
    ///
    /// # Returns
    /// Updated `Session` in `SessionStatus::Active`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Adapter`, or `DomainError::Pty`.
    pub fn wake_session(
        &self,
        session_id: &str,
        cols: u16,
        rows: u16,
        on_output: PtyOutputCallback,
        on_exit: PtyExitCallback,
    ) -> Result<Session, DomainError> {
        let mut session = self.session_repo.get_by_id(session_id)?;
        if let Some(ref ext_uuid) = session.external_uuid {
            let our_pid = self.pty_provider.get_pid(&session.id);
            if self.monitor.is_uuid_open_externally(ext_uuid, our_pid) {
                return Err(DomainError::Validation(
                    "Session is already open in another terminal instance".to_string(),
                ));
            }
        }

        let project = self.project_repo.get_by_id(&session.project_id)?;
        let adapter = self.resolve_adapter(session.agent_type)?;

        let cmd = adapter.build_resume_command(Path::new(&project.path), &session)?;
        self.pty_provider
            .spawn(&session.id, &cmd, cols, rows, on_output, on_exit)?;

        session.status = SessionStatus::Active;
        session.last_active_at = Utc::now();
        self.session_repo.update(&session)
    }

    /// Writes user input to an active session's PTY.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `data` - UTF-8 input payload.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Pty`.
    pub fn write_input(&self, session_id: &str, data: &str) -> Result<(), DomainError> {
        self.pty_provider.write(session_id, data)
    }

    /// Resizes an active session's PTY dimensions.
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
    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), DomainError> {
        self.pty_provider.resize(session_id, cols, rows)
    }

    /// Updates mutable user metadata (name, color tag, pin, external UUID, model/effort/mode).
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    /// * `name` - Optional replacement name.
    /// * `tag_color` - Optional replacement color strip (`Some(None)` clears the strip).
    /// * `pinned` - Optional pin state.
    /// * `external_uuid` - Optional CLI conversation UUID.
    /// * `model` - Optional model override.
    /// * `effort` - Optional reasoning effort override.
    /// * `mode` - Optional execution mode override.
    ///
    /// # Returns
    /// Updated `Session`.
    ///
    /// # Errors
    /// Returns `DomainError::NotFound` or `DomainError::Persistence`.
    #[allow(clippy::too_many_arguments)]
    pub fn update_metadata(
        &self,
        session_id: &str,
        name: Option<String>,
        tag_color: Option<Option<SessionTagColor>>,
        pinned: Option<bool>,
        external_uuid: Option<Option<String>>,
        model: Option<Option<String>>,
        effort: Option<EffortLevel>,
        mode: Option<AgentMode>,
    ) -> Result<Session, DomainError> {
        let mut session = self.session_repo.get_by_id(session_id)?;
        if let Some(new_name) = name {
            let trimmed = new_name.trim();
            if trimmed.is_empty() {
                return Err(DomainError::Validation(
                    "Session name cannot be empty".to_string(),
                ));
            }
            if trimmed.chars().count() > MAX_SESSION_NAME_LEN {
                return Err(DomainError::Validation(format!(
                    "Session name cannot exceed {MAX_SESSION_NAME_LEN} characters"
                )));
            }
            session.name = trimmed.to_string();
        }
        if let Some(color) = tag_color {
            session.tag_color = color;
        }
        if let Some(pin) = pinned {
            session.pinned = pin;
        }
        if let Some(uuid) = external_uuid {
            session.external_uuid = uuid;
        }
        if let Some(m) = model {
            session.model = m;
        }
        if let Some(e) = effort {
            session.effort = e;
        }
        if let Some(md) = mode {
            session.mode = md;
        }
        self.session_repo.update(&session)
    }

    /// Retrieves the saved hibernation scrollback snapshot for a session.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    ///
    /// # Returns
    /// `Some(SessionSnapshot)` if stored, otherwise `None`.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` on query failure.
    pub fn get_snapshot(&self, session_id: &str) -> Result<Option<SessionSnapshot>, DomainError> {
        self.session_repo.get_snapshot(session_id)
    }

    /// Marks all persisted `Active` sessions as `Sleeping` and terminates any lingering PTYs.
    /// Called on application startup and shutdown so session statuses always match live PTY state.
    ///
    /// # Returns
    /// Number of sessions transitioned to `Sleeping`.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` on failure.
    pub fn sleep_all_active_sessions(&self) -> Result<usize, DomainError> {
        let sessions = self.session_repo.list_all()?;
        let mut count = 0usize;
        for mut session in sessions {
            if session.status == SessionStatus::Active {
                let _ = self.pty_provider.kill(&session.id);
                session.status = SessionStatus::Sleeping;
                self.session_repo.update(&session)?;
                count += 1;
            }
        }
        Ok(count)
    }

    /// Hibernates all active sessions idle longer than `auto_sleep_minutes`.
    ///
    /// # Returns
    /// List of session IDs that were put to sleep.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` or `DomainError::Pty`.
    pub fn hibernate_idle_sessions(&self) -> Result<Vec<String>, DomainError> {
        let cutoff = Utc::now() - Duration::minutes(self.config.sessions.auto_sleep_minutes as i64);
        let sessions = self.session_repo.list_all()?;
        let mut slept = Vec::new();

        for session in sessions {
            if session.status == SessionStatus::Active && session.last_active_at < cutoff {
                let existing_snapshot = self
                    .session_repo
                    .get_snapshot(&session.id)?
                    .map(|snap| snap.scrollback_text)
                    .unwrap_or_default();
                self.sleep_session(&session.id, &existing_snapshot)?;
                slept.push(session.id);
            }
        }
        Ok(slept)
    }

    /// Computes live RAM and on-disk storage metrics for all sessions of a project.
    ///
    /// # Args
    /// * `project_id` - Target project identifier.
    ///
    /// # Returns
    /// Map of `session_id -> SessionMetrics`.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` on query failure.
    pub fn project_metrics(
        &self,
        project_id: &str,
    ) -> Result<HashMap<String, SessionMetrics>, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        let sessions = self.session_repo.list_by_project(project_id)?;
        let disk_by_uuid: HashMap<(AgentType, String), u64> = self
            .discovery
            .discover_project_sessions(&project.path)
            .unwrap_or_default()
            .into_iter()
            .map(|d| ((d.agent_type, d.external_uuid), d.disk_bytes))
            .collect();

        let mut metrics = HashMap::new();
        for session in sessions {
            let our_pid = self.pty_provider.get_pid(&session.id);
            let ram_mb = our_pid
                .map(|pid| self.monitor.process_tree_memory_mb(pid))
                .unwrap_or(0);
            let is_open_externally = session
                .external_uuid
                .as_deref()
                .map(|uuid| self.monitor.is_uuid_open_externally(uuid, our_pid))
                .unwrap_or(false);
            let disk_bytes = session
                .external_uuid
                .as_deref()
                .map(|uuid| {
                    disk_by_uuid
                        .get(&(session.agent_type, uuid.to_string()))
                        .copied()
                        .unwrap_or_else(|| {
                            self.adapters
                                .get(&session.agent_type)
                                .map(|a| a.disk_usage_bytes(uuid))
                                .unwrap_or(0)
                        })
                })
                .unwrap_or(0);
            metrics.insert(
                session.id,
                SessionMetrics {
                    ram_mb,
                    disk_bytes,
                    is_open_externally,
                },
            );
        }

        Ok(metrics)
    }

    /// Saves pasted clipboard image bytes into a temporary per-session attachment file.
    ///
    /// # Args
    /// * `session_id` - Session owning the pasted image.
    /// * `bytes` - Raw PNG image bytes.
    ///
    /// # Returns
    /// Absolute filesystem path to the saved PNG file.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` if bytes are empty or `DomainError::Filesystem` on I/O error.
    pub fn save_clipboard_image(
        &self,
        session_id: &str,
        bytes: &[u8],
    ) -> Result<PathBuf, DomainError> {
        if !is_safe_path_segment(session_id) {
            return Err(DomainError::Validation(
                "Invalid session identifier".to_string(),
            ));
        }
        let _ = self.session_repo.get_by_id(session_id)?;
        if bytes.is_empty() {
            return Err(DomainError::Validation(
                "Clipboard image payload is empty".to_string(),
            ));
        }

        let dir = std::env::temp_dir()
            .join(ATTACHMENTS_DIR_NAME)
            .join(session_id);
        fs::create_dir_all(&dir).map_err(|err| {
            DomainError::Filesystem(format!("Failed to create attachment dir: {err}"))
        })?;

        let file_name = format!("clipboard_{}.png", Utc::now().format("%Y%m%d_%H%M%S_%3f"));
        let path = dir.join(file_name);
        fs::write(&path, bytes)
            .map_err(|err| DomainError::Filesystem(format!("Failed to write image file: {err}")))?;
        Ok(path)
    }

    fn resolve_adapter(&self, agent_type: AgentType) -> Result<Arc<dyn AgentAdapter>, DomainError> {
        self.adapters.get(&agent_type).cloned().ok_or_else(|| {
            DomainError::Adapter(format!("No adapter registered for {agent_type:?}"))
        })
    }
}
