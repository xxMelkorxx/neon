use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::{DateTime, Duration, Utc};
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
use crate::utils::proxy::detect_running_socks5h_proxy;

const ATTACHMENTS_DIR_NAME: &str = "neon-attachments";
const QUICK_TERM_PREFIX: &str = "quick-term:";

/// Application use-case service orchestrating session lifecycle, discovery sync, PTY, and hibernation.
pub struct SessionService {
    project_repo: Arc<dyn ProjectRepository>,
    session_repo: Arc<dyn SessionRepository>,
    pty_provider: Arc<dyn PtyProvider>,
    adapters: HashMap<AgentType, Arc<dyn AgentAdapter>>,
    discovery: Arc<dyn ProjectDiscoveryProvider>,
    monitor: Arc<dyn ResourceMonitor>,
    config: AppConfig,
    last_activity: Arc<Mutex<HashMap<String, DateTime<Utc>>>>,
    last_input_at: Arc<Mutex<HashMap<String, DateTime<Utc>>>>,
    session_proxy: Arc<Mutex<HashMap<String, Option<String>>>>,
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
            last_activity: Arc::new(Mutex::new(HashMap::new())),
            last_input_at: Arc::new(Mutex::new(HashMap::new())),
            session_proxy: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    fn record_session_proxy(&self, session_id: &str, agent_type: AgentType, proxy: Option<String>) {
        if agent_type != AgentType::Agy {
            return;
        }
        if let Ok(mut map) = self.session_proxy.lock() {
            map.insert(session_id.to_string(), proxy);
        }
    }

    fn touch_activity(&self, session_id: &str) {
        if let Ok(mut map) = self.last_activity.lock() {
            map.insert(session_id.to_string(), Utc::now());
        }
    }

    fn touch_input(&self, session_id: &str) {
        let now = Utc::now();
        if let Ok(mut map) = self.last_activity.lock() {
            map.insert(session_id.to_string(), now);
        }
        if let Ok(mut map) = self.last_input_at.lock() {
            map.insert(session_id.to_string(), now);
        }
    }

    fn clear_activity(&self, session_id: &str) {
        if let Ok(mut map) = self.last_activity.lock() {
            map.remove(session_id);
        }
        if let Ok(mut map) = self.last_input_at.lock() {
            map.remove(session_id);
        }
        if let Ok(mut map) = self.session_proxy.lock() {
            map.remove(session_id);
        }
    }

    fn wrap_output_callback(&self, session_id: &str, inner: PtyOutputCallback) -> PtyOutputCallback {
        let activity = Arc::clone(&self.last_activity);
        let sid = session_id.to_string();
        Arc::new(move |ev_session_id: String, chunk: String| {
            if let Ok(mut map) = activity.lock() {
                map.insert(sid.clone(), Utc::now());
            }
            inner(ev_session_id, chunk);
        })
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
        let wrapped_output = self.wrap_output_callback(&saved.id, on_output);
        if let Err(err) = self
            .pty_provider
            .spawn(&saved.id, &cmd, cols, rows, wrapped_output, on_exit)
        {
            let _ = self.session_repo.delete(&saved.id);
            return Err(err);
        }
        self.touch_activity(&saved.id);
        self.record_session_proxy(
            &saved.id,
            agent_type,
            cmd.env.get("ALL_PROXY").cloned(),
        );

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

        let mut known_by_uuid: HashMap<(AgentType, String), Session> = HashMap::new();
        let mut unbound_active: Vec<Session> = Vec::new();
        let mut bound_active: Vec<Session> = Vec::new();
        for sess in existing {
            if let Some(ref u) = sess.external_uuid {
                if sess.status == SessionStatus::Active && sess.agent_type != AgentType::Zsh {
                    bound_active.push(sess.clone());
                }
                known_by_uuid.insert((sess.agent_type, u.clone()), sess);
            } else if sess.status == SessionStatus::Active && sess.agent_type != AgentType::Zsh {
                unbound_active.push(sess);
            }
        }
        unbound_active.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        let input_snapshot: HashMap<String, DateTime<Utc>> = self
            .last_input_at
            .lock()
            .map(|m| m.clone())
            .unwrap_or_default();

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
                    let mut changed = false;
                    // Upgrade auto-imported UUID-only names once a human-readable title is available.
                    if existing_sess.name == item.external_uuid && display_name != item.external_uuid {
                        existing_sess.name = display_name;
                        changed = true;
                    }
                    let effective_empty = item.is_empty && !input_snapshot.contains_key(&existing_sess.id);
                    if existing_sess.is_empty != effective_empty {
                        existing_sess.is_empty = effective_empty;
                        changed = true;
                    }
                    if changed {
                        let _ = self.session_repo.update(&existing_sess);
                    }
                    continue;
                }

                // Bind newly created on-disk CLI session to an unbound active Neon session instead of duplicating it.
                // Prefer sessions that actually received user input closest to the disk file's modified_at.
                let bind_window = Duration::seconds(10);
                let best_pos = unbound_active
                    .iter()
                    .enumerate()
                    .filter(|(_, s)| {
                        s.agent_type == item.agent_type
                            && item.modified_at >= s.created_at - bind_window
                    })
                    .filter(|(_, s)| {
                        // When multiple unbound sessions exist, require user input for non-empty CLI transcripts.
                        item.is_empty
                            || unbound_active.len() == 1
                            || input_snapshot.contains_key(&s.id)
                    })
                    .min_by_key(|(_, s)| {
                        let has_input_rank: u8 = if input_snapshot.contains_key(&s.id) { 0 } else { 1 };
                        let ref_time = input_snapshot.get(&s.id).copied().unwrap_or(s.created_at);
                        let delta_ms = (item.modified_at - ref_time).num_milliseconds().abs();
                        (has_input_rank, delta_ms)
                    })
                    .map(|(idx, _)| idx);

                if let Some(pos) = best_pos {
                    let mut bound = unbound_active.remove(pos);
                    bound.external_uuid = Some(item.external_uuid);
                    bound.is_empty = item.is_empty;
                    let _ = self.session_repo.update(&bound);
                    continue;
                }

                // Detect `/clear` or `/new` inside an already-bound active CLI session:
                // the new UUID is actively locked while the session's previous UUID released its lock.
                if !bound_active.is_empty()
                    && self.monitor.is_uuid_open_externally(&item.external_uuid, None)
                {
                    let rebound_pos = bound_active
                        .iter()
                        .enumerate()
                        .filter(|(_, s)| {
                            s.agent_type == item.agent_type
                                && input_snapshot.contains_key(&s.id)
                                && item.modified_at >= s.created_at - bind_window
                                && s.external_uuid
                                    .as_deref()
                                    .map(|old_u| !self.monitor.is_uuid_open_externally(old_u, None))
                                    .unwrap_or(false)
                        })
                        .min_by_key(|(_, s)| {
                            let ref_time = input_snapshot.get(&s.id).copied().unwrap_or(s.created_at);
                            (item.modified_at - ref_time).num_milliseconds().abs()
                        })
                        .map(|(idx, _)| idx);

                    if let Some(pos) = rebound_pos {
                        let mut rebound = bound_active.remove(pos);
                        rebound.external_uuid = Some(item.external_uuid);
                        rebound.is_empty = item.is_empty;
                        let _ = self.session_repo.update(&rebound);
                        continue;
                    }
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
        self.clear_activity(&session.id);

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
            if session.is_empty && session.status != SessionStatus::Active {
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

        if session.external_uuid.is_none() && session.agent_type != AgentType::Zsh {
            self.try_bind_external_uuid(&mut session);
        }
        self.clear_activity(&session.id);

        session.status = SessionStatus::Sleeping;
        session.last_active_at = Utc::now();
        self.session_repo.update(&session)
    }

    fn try_bind_external_uuid(&self, session: &mut Session) {
        let last_input = self
            .last_input_at
            .lock()
            .ok()
            .and_then(|m| m.get(&session.id).copied());
        let Ok(project) = self.project_repo.get_by_id(&session.project_id) else {
            return;
        };
        let Ok(discovered) = self.discovery.discover_project_sessions(&project.path) else {
            return;
        };
        let project_sessions = self
            .session_repo
            .list_by_project(&session.project_id)
            .unwrap_or_default();
        let known: std::collections::HashSet<(AgentType, String)> = project_sessions
            .iter()
            .filter_map(|s| s.external_uuid.clone().map(|u| (s.agent_type, u)))
            .collect();
        let other_unbound_exists = project_sessions.iter().any(|s| {
            s.id != session.id
                && s.status == SessionStatus::Active
                && s.agent_type == session.agent_type
                && s.external_uuid.is_none()
        });

        let bind_window = Duration::seconds(10);
        let ref_time = last_input.unwrap_or(session.created_at);
        if let Some(matched) = discovered
            .into_iter()
            .filter(|item| {
                item.agent_type == session.agent_type
                    && item.modified_at >= session.created_at - bind_window
                    && !known.contains(&(item.agent_type, item.external_uuid.clone()))
                    && (item.is_empty || last_input.is_some() || !other_unbound_exists)
            })
            .min_by_key(|item| (item.modified_at - ref_time).num_milliseconds().abs())
        {
            session.external_uuid = Some(matched.external_uuid);
            session.is_empty = matched.is_empty;
        }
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
        let wrapped_output = self.wrap_output_callback(&session.id, on_output);
        self.pty_provider
            .spawn(&session.id, &cmd, cols, rows, wrapped_output, on_exit)?;
        self.touch_activity(&session.id);
        self.record_session_proxy(
            &session.id,
            session.agent_type,
            cmd.env.get("ALL_PROXY").cloned(),
        );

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
        self.touch_input(session_id);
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
                self.clear_activity(&session.id);
                session.status = SessionStatus::Sleeping;
                self.session_repo.update(&session)?;
                count += 1;
            }
        }
        Ok(count)
    }

    /// Hibernates all active, unpinned sessions idle longer than `auto_sleep_minutes`.
    ///
    /// # Returns
    /// List of session IDs that were put to sleep.
    ///
    /// # Errors
    /// Returns `DomainError::Persistence` or `DomainError::Pty`.
    pub fn hibernate_idle_sessions(&self) -> Result<Vec<String>, DomainError> {
        let cutoff = Utc::now() - Duration::minutes(self.config.sessions.auto_sleep_minutes as i64);
        let sessions = self.session_repo.list_all()?;
        let activity_snapshot: HashMap<String, DateTime<Utc>> = self
            .last_activity
            .lock()
            .map(|m| m.clone())
            .unwrap_or_default();
        let mut slept = Vec::new();

        for session in sessions {
            if session.status != SessionStatus::Active || session.pinned {
                continue;
            }
            let effective_last_active = activity_snapshot
                .get(&session.id)
                .copied()
                .unwrap_or(session.last_active_at);
            if effective_last_active < cutoff {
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

    /// Checks whether an active `agy` session's startup SOCKS5 proxy differs from the currently running proxy.
    ///
    /// # Args
    /// * `session_id` - Target session identifier.
    ///
    /// # Returns
    /// `true` if the session is tracked with a different `ALL_PROXY` than the currently running `socks5://` process.
    pub fn is_session_proxy_stale(&self, session_id: &str) -> bool {
        let recorded = self
            .session_proxy
            .lock()
            .ok()
            .and_then(|map| map.get(session_id).cloned());
        match recorded {
            Some(started_proxy) => started_proxy != detect_running_socks5h_proxy(),
            None => false,
        }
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

        let has_active_agy = sessions
            .iter()
            .any(|s| s.agent_type == AgentType::Agy && s.status == SessionStatus::Active);
        let current_proxy = if has_active_agy {
            detect_running_socks5h_proxy()
        } else {
            None
        };
        let proxy_snapshot: HashMap<String, Option<String>> = self
            .session_proxy
            .lock()
            .map(|m| m.clone())
            .unwrap_or_default();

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
            let proxy_stale = if session.agent_type == AgentType::Agy
                && session.status == SessionStatus::Active
            {
                proxy_snapshot
                    .get(&session.id)
                    .map(|started| *started != current_proxy)
                    .unwrap_or(false)
            } else {
                false
            };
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
                    proxy_stale,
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

    /// Opens (or reuses) a lightweight project-scoped shell PTY outside persisted AI sessions.
    ///
    /// # Args
    /// * `project_id` - Owning project identifier.
    /// * `cols` - Initial terminal width in columns.
    /// * `rows` - Initial terminal height in rows.
    /// * `on_output` - Callback for PTY stdout chunks.
    /// * `on_exit` - Callback for PTY process exit.
    ///
    /// # Returns
    /// Synthetic PTY identifier (`quick-term:<project_id>`).
    ///
    /// # Errors
    /// Returns `DomainError::NotFound`, `DomainError::Adapter`, or `DomainError::Pty`.
    pub fn open_quick_terminal(
        &self,
        project_id: &str,
        cols: u16,
        rows: u16,
        on_output: PtyOutputCallback,
        on_exit: PtyExitCallback,
    ) -> Result<String, DomainError> {
        let project = self.project_repo.get_by_id(project_id)?;
        let pty_id = format!("{QUICK_TERM_PREFIX}{}", project.id);
        if self.pty_provider.get_pid(&pty_id).is_some() {
            return Ok(pty_id);
        }

        let adapter = self.resolve_adapter(AgentType::Zsh)?;
        let profile = self.config.agent_profile(AgentType::Zsh);
        let now = Utc::now();
        let ephemeral = Session {
            id: pty_id.clone(),
            project_id: project.id.clone(),
            name: "Quick Terminal".to_string(),
            agent_type: AgentType::Zsh,
            external_uuid: None,
            status: SessionStatus::Active,
            tag_color: None,
            pinned: false,
            is_empty: false,
            model: None,
            effort: profile.default_effort,
            mode: profile.default_mode,
            last_active_at: now,
            created_at: now,
        };
        let cmd = adapter.build_spawn_command(Path::new(&project.path), &ephemeral)?;
        self.pty_provider
            .spawn(&pty_id, &cmd, cols, rows, on_output, on_exit)?;
        Ok(pty_id)
    }

    /// Terminates the project-scoped quick shell PTY if it is running.
    ///
    /// # Args
    /// * `project_id` - Owning project identifier.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Pty` if termination fails.
    pub fn close_quick_terminal(&self, project_id: &str) -> Result<(), DomainError> {
        let pty_id = format!("{QUICK_TERM_PREFIX}{project_id}");
        self.pty_provider.kill(&pty_id)
    }

    fn resolve_adapter(&self, agent_type: AgentType) -> Result<Arc<dyn AgentAdapter>, DomainError> {
        self.adapters.get(&agent_type).cloned().ok_or_else(|| {
            DomainError::Adapter(format!("No adapter registered for {agent_type:?}"))
        })
    }
}
