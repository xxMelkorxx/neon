use std::collections::HashMap;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

use crate::config::schema::AppConfig;
use crate::domain::enums::AgentType;
use crate::domain::models::{
    DiscoveredProject, FileEntry, GitStatusSummary, HandoffResult, IssueFilter, IssueListResponse,
    McpServerItem, Project, RuleItem, Session, SessionMetrics, SessionSnapshot, SkillItem,
    TrackerConfigInput, TrackerConfigView,
};
use crate::domain::ports::pty::{PtyExitCallback, PtyOutputCallback};
use crate::presentation::dto::{
    AddProjectRequest, CreateSessionRequest, PtyExitEvent, PtyOutputEvent,
    UpdateSessionMetaRequest,
};
use crate::presentation::state::AppState;

const EVENT_PTY_OUTPUT: &str = "pty:output";
const EVENT_PTY_EXIT: &str = "pty:exit";
const DEFAULT_HANDOFF_COLS: u16 = 120;
const DEFAULT_HANDOFF_ROWS: u16 = 32;

fn build_callbacks(app: AppHandle) -> (PtyOutputCallback, PtyExitCallback) {
    let app_out = app.clone();
    let on_output: PtyOutputCallback = Arc::new(move |session_id, data| {
        let _ = app_out.emit(EVENT_PTY_OUTPUT, PtyOutputEvent { session_id, data });
    });

    let on_exit: PtyExitCallback = Arc::new(move |session_id, exit_code| {
        let _ = app.emit(
            EVENT_PTY_EXIT,
            PtyExitEvent {
                session_id,
                exit_code,
            },
        );
    });

    (on_output, on_exit)
}

/// Returns the loaded application configuration.
///
/// # Args
/// * `state` - Managed `AppState`.
///
/// # Returns
/// Cloned `AppConfig`.
#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> AppConfig {
    state.config.clone()
}

/// Lists all registered projects.
///
/// # Args
/// * `state` - Managed `AppState`.
///
/// # Returns
/// Vector of `Project` records.
///
/// # Errors
/// Returns an error message string if persistence fails.
#[tauri::command]
pub fn list_projects(state: State<'_, AppState>) -> Result<Vec<Project>, String> {
    state
        .project_service
        .list_projects()
        .map_err(|e| e.to_string())
}

/// Discovers local projects that already contain CLI agent sessions or configuration folders.
///
/// # Args
/// * `state` - Managed `AppState`.
///
/// # Returns
/// List of `DiscoveredProject` entries.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn discover_projects(state: State<'_, AppState>) -> Result<Vec<DiscoveredProject>, String> {
    state
        .project_service
        .discover_projects()
        .map_err(|e| e.to_string())
}

/// Opens a native OS folder selection dialog and returns the chosen path.
///
/// # Args
/// * `app` - Tauri application handle.
///
/// # Returns
/// Selected directory path string, or `None` if cancelled.
#[tauri::command]
pub async fn pick_directory(app: AppHandle) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folder()
            .and_then(|fp| fp.into_path().ok())
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

/// Opens a native OS file picker dialog off the main thread and returns the selected file path.
///
/// # Args
/// * `app` - Tauri application handle.
///
/// # Returns
/// Selected file path string, or `None` if cancelled.
#[tauri::command]
pub async fn pick_file(app: AppHandle) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_file()
            .and_then(|fp| fp.into_path().ok())
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

/// Registers a new workspace project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `request` - Project creation payload.
///
/// # Returns
/// Created `Project`.
///
/// # Errors
/// Returns a validation or persistence error string.
#[tauri::command]
pub fn add_project(
    state: State<'_, AppState>,
    request: AddProjectRequest,
) -> Result<Project, String> {
    state
        .project_service
        .add_project(&request.name, &request.path, request.default_agent)
        .map_err(|e| e.to_string())
}

/// Detects which supported CLI agents are installed in `PATH`.
///
/// # Args
/// * `state` - Managed `AppState`.
///
/// # Returns
/// Vector of installed `AgentType` values.
#[tauri::command]
pub fn detect_installed_agents(state: State<'_, AppState>) -> Vec<AgentType> {
    state.project_service.detect_installed_agents()
}

/// Deletes a registered project and its sessions, optionally purging CLI session folders.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
/// * `purge_cli_sessions` - Whether to also delete CLI session metadata folders.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn delete_project(
    state: State<'_, AppState>,
    project_id: String,
    purge_cli_sessions: bool,
) -> Result<(), String> {
    state
        .project_service
        .delete_project(&project_id, purge_cli_sessions)
        .map_err(|e| e.to_string())
}

/// Lists all sessions belonging to a project (auto-syncing discovered CLI sessions).
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Parent project identifier.
///
/// # Returns
/// Vector of `Session` records.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub async fn list_sessions(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<Session>, String> {
    let service = Arc::clone(&state.session_service);
    tauri::async_runtime::spawn_blocking(move || service.list_by_project(&project_id))
        .await
        .map_err(|e| format!("Failed to join list_sessions task: {e}"))?
        .map_err(|e| e.to_string())
}

/// Permanently deletes a session and its on-disk CLI files.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn delete_session(state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    state
        .session_service
        .delete_session(&session_id)
        .map_err(|e| e.to_string())
}

/// Permanently deletes all empty sessions belonging to a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
///
/// # Returns
/// Count of removed empty sessions.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn delete_empty_sessions(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<usize, String> {
    state
        .session_service
        .delete_empty_sessions(&project_id)
        .map_err(|e| e.to_string())
}

/// Creates a new session and spawns its backing PTY.
///
/// # Args
/// * `app` - Tauri application handle for event emission.
/// * `state` - Managed `AppState`.
/// * `request` - Session creation request.
///
/// # Returns
/// Created active `Session`.
///
/// # Errors
/// Returns an error string if creation or PTY spawn fails.
#[tauri::command]
pub fn create_session(
    app: AppHandle,
    state: State<'_, AppState>,
    request: CreateSessionRequest,
) -> Result<Session, String> {
    let (on_output, on_exit) = build_callbacks(app);
    state
        .session_service
        .create_and_spawn(
            &request.project_id,
            &request.name,
            request.agent_type,
            request.cols,
            request.rows,
            on_output,
            on_exit,
        )
        .map_err(|e| e.to_string())
}

/// Opens or reuses a lightweight `zsh` quick terminal for a project.
///
/// # Args
/// * `app` - Tauri application handle for event emission.
/// * `state` - Managed `AppState`.
/// * `project_id` - Owning project identifier.
/// * `cols` - Initial terminal column count.
/// * `rows` - Initial terminal row count.
///
/// # Returns
/// Synthetic PTY identifier (`quick-term:<project_id>`).
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn open_quick_terminal(
    app: AppHandle,
    state: State<'_, AppState>,
    project_id: String,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    let (on_output, on_exit) = build_callbacks(app);
    state
        .session_service
        .open_quick_terminal(&project_id, cols, rows, on_output, on_exit)
        .map_err(|e| e.to_string())
}

/// Closes a project's lightweight `zsh` quick terminal PTY.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Owning project identifier.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn close_quick_terminal(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<(), String> {
    state
        .session_service
        .close_quick_terminal(&project_id)
        .map_err(|e| e.to_string())
}

/// Hibernates an active session and persists its scrollback snapshot.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `scrollback_text` - Captured terminal scrollback text.
///
/// # Returns
/// Updated `Session` in sleeping status.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn sleep_session(
    state: State<'_, AppState>,
    session_id: String,
    scrollback_text: String,
) -> Result<Session, String> {
    state
        .session_service
        .sleep_session(&session_id, &scrollback_text)
        .map_err(|e| e.to_string())
}

/// Hibernates all active sessions idle longer than `auto_sleep_minutes`.
///
/// # Args
/// * `state` - Managed `AppState`.
///
/// # Returns
/// List of session IDs that were hibernated.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn hibernate_idle_sessions(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state
        .session_service
        .hibernate_idle_sessions()
        .map_err(|e| e.to_string())
}

/// Wakes a sleeping session and spawns its resume command.
///
/// # Args
/// * `app` - Tauri application handle.
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `cols` - Terminal width in columns.
/// * `rows` - Terminal height in rows.
///
/// # Returns
/// Updated `Session` in active status.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn wake_session(
    app: AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<Session, String> {
    let (on_output, on_exit) = build_callbacks(app);
    state
        .session_service
        .wake_session(&session_id, cols, rows, on_output, on_exit)
        .map_err(|e| e.to_string())
}

/// Writes UTF-8 input to an active PTY.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `data` - Input payload.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn pty_write(
    state: State<'_, AppState>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    state
        .session_service
        .write_input(&session_id, &data)
        .map_err(|e| e.to_string())
}

/// Resizes an active PTY window.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `cols` - New column count.
/// * `rows` - New row count.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn pty_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state
        .session_service
        .resize(&session_id, cols, rows)
        .map_err(|e| e.to_string())
}

/// Updates session metadata such as name, color strip, pin, or model flags.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `request` - Metadata update payload.
///
/// # Returns
/// Updated `Session`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn update_session_meta(
    state: State<'_, AppState>,
    request: UpdateSessionMetaRequest,
) -> Result<Session, String> {
    state
        .session_service
        .update_metadata(
            &request.session_id,
            request.name,
            request.tag_color,
            request.pinned,
            request.external_uuid,
            request.model,
            request.effort,
            request.mode,
        )
        .map_err(|e| e.to_string())
}

/// Returns the saved scrollback snapshot for a session if available.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
///
/// # Returns
/// Optional `SessionSnapshot`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn get_session_snapshot(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Option<SessionSnapshot>, String> {
    state
        .session_service
        .get_snapshot(&session_id)
        .map_err(|e| e.to_string())
}

/// Checks whether an active `agy` session's proxy differs from the currently running SOCKS5 proxy.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
///
/// # Returns
/// `true` when the session should be restarted to pick up the current proxy.
#[tauri::command]
pub async fn check_session_proxy_stale(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<bool, String> {
    let service = Arc::clone(&state.session_service);
    tauri::async_runtime::spawn_blocking(move || service.is_session_proxy_stale(&session_id))
        .await
        .map_err(|e| format!("Failed to join check_session_proxy_stale task: {e}"))
}

/// Returns live RAM and disk usage metrics for all sessions of a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
///
/// # Returns
/// Map of `session_id -> SessionMetrics`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub async fn get_runtime_metrics(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<HashMap<String, SessionMetrics>, String> {
    let service = Arc::clone(&state.session_service);
    tauri::async_runtime::spawn_blocking(move || service.project_metrics(&project_id))
        .await
        .map_err(|e| format!("Failed to join get_runtime_metrics task: {e}"))?
        .map_err(|e| e.to_string())
}

/// Saves pasted clipboard PNG bytes into a temporary attachment file.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Owning session identifier.
/// * `bytes` - Raw PNG byte vector.
///
/// # Returns
/// Absolute filesystem path to the saved image.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn save_clipboard_image(
    state: State<'_, AppState>,
    session_id: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    state
        .session_service
        .save_clipboard_image(&session_id, &bytes)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

/// Lists direct children of a directory inside a project workspace.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
/// * `relative_dir` - Relative subdirectory path (empty for root).
///
/// # Returns
/// Sorted list of `FileEntry` items.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn list_project_files(
    state: State<'_, AppState>,
    project_id: String,
    relative_dir: String,
) -> Result<Vec<FileEntry>, String> {
    state
        .workspace_service
        .list_project_files(&project_id, &relative_dir)
        .map_err(|e| e.to_string())
}

/// Reads UTF-8 text content of a project file.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
/// * `relative_path` - Relative path inside the project.
///
/// # Returns
/// File contents string.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn read_project_file(
    state: State<'_, AppState>,
    project_id: String,
    relative_path: String,
) -> Result<String, String> {
    state
        .workspace_service
        .read_project_file(&project_id, &relative_path)
        .map_err(|e| e.to_string())
}

/// Writes UTF-8 text content to a project file.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
/// * `relative_path` - Relative path inside the project.
/// * `content` - Updated file text.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn write_project_file(
    state: State<'_, AppState>,
    project_id: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    state
        .workspace_service
        .write_project_file(&project_id, &relative_path, &content)
        .map_err(|e| e.to_string())
}

/// Lists files inside a session's Brain/Scratch storage directory.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `relative_dir` - Relative subdirectory inside session storage.
///
/// # Returns
/// Sorted list of `FileEntry` items.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn list_brain_files(
    state: State<'_, AppState>,
    session_id: String,
    relative_dir: String,
) -> Result<Vec<FileEntry>, String> {
    state
        .workspace_service
        .list_brain_files(&session_id, &relative_dir)
        .map_err(|e| e.to_string())
}

/// Reads UTF-8 content of a file inside a session's Brain/Scratch directory.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `relative_path` - Relative path inside session storage.
///
/// # Returns
/// File content string.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn read_brain_file(
    state: State<'_, AppState>,
    session_id: String,
    relative_path: String,
) -> Result<String, String> {
    state
        .workspace_service
        .read_brain_file(&session_id, &relative_path)
        .map_err(|e| e.to_string())
}

/// Writes updated UTF-8 content to a file inside a session's Brain/Scratch directory.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `relative_path` - Relative path inside session storage.
/// * `content` - Updated text.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn write_brain_file(
    state: State<'_, AppState>,
    session_id: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    state
        .workspace_service
        .write_brain_file(&session_id, &relative_path, &content)
        .map_err(|e| e.to_string())
}

/// Deletes a file or directory inside a session's Brain/Scratch storage.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `relative_path` - Relative path to delete.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn delete_brain_entry(
    state: State<'_, AppState>,
    session_id: String,
    relative_path: String,
) -> Result<(), String> {
    state
        .workspace_service
        .delete_brain_entry(&session_id, &relative_path)
        .map_err(|e| e.to_string())
}

/// Renames a file or directory inside a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
/// * `relative_path` - Existing relative path.
/// * `new_name` - New entry name.
///
/// # Returns
/// New relative path.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn rename_project_entry(
    state: State<'_, AppState>,
    project_id: String,
    relative_path: String,
    new_name: String,
) -> Result<String, String> {
    state
        .workspace_service
        .rename_project_entry(&project_id, &relative_path, &new_name)
        .map_err(|e| e.to_string())
}

/// Deletes a file or directory inside a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
/// * `relative_path` - Relative path to delete.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn delete_project_entry(
    state: State<'_, AppState>,
    project_id: String,
    relative_path: String,
) -> Result<(), String> {
    state
        .workspace_service
        .delete_project_entry(&project_id, &relative_path)
        .map_err(|e| e.to_string())
}

/// Reveals a project file or directory in the host OS file manager.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
/// * `relative_path` - Relative path inside the project.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn reveal_project_entry(
    state: State<'_, AppState>,
    project_id: String,
    relative_path: String,
) -> Result<(), String> {
    state
        .workspace_service
        .reveal_project_entry(&project_id, &relative_path)
        .map_err(|e| e.to_string())
}

/// Renames a file or directory inside a session's Brain/Scratch storage.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `relative_path` - Existing relative path.
/// * `new_name` - New entry name.
///
/// # Returns
/// New relative path.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn rename_brain_entry(
    state: State<'_, AppState>,
    session_id: String,
    relative_path: String,
    new_name: String,
) -> Result<String, String> {
    state
        .workspace_service
        .rename_brain_entry(&session_id, &relative_path, &new_name)
        .map_err(|e| e.to_string())
}

/// Reveals a Brain/Scratch file or directory in the host OS file manager.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `session_id` - Target session identifier.
/// * `relative_path` - Relative path inside session storage.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn reveal_brain_entry(
    state: State<'_, AppState>,
    session_id: String,
    relative_path: String,
) -> Result<(), String> {
    state
        .workspace_service
        .reveal_brain_entry(&session_id, &relative_path)
        .map_err(|e| e.to_string())
}

/// Returns Git branches and recent commits for a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
///
/// # Returns
/// `GitStatusSummary`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub async fn git_status(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<GitStatusSummary, String> {
    let service = Arc::clone(&state.workspace_service);
    tauri::async_runtime::spawn_blocking(move || service.git_status(&project_id))
        .await
        .map_err(|e| format!("Failed to join git_status task: {e}"))?
        .map_err(|e| e.to_string())
}

/// Checks out an existing Git branch in a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
/// * `branch_name` - Branch to check out.
///
/// # Returns
/// Updated `GitStatusSummary`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn git_checkout(
    state: State<'_, AppState>,
    project_id: String,
    branch_name: String,
) -> Result<GitStatusSummary, String> {
    state
        .workspace_service
        .git_checkout(&project_id, &branch_name)
        .map_err(|e| e.to_string())
}

/// Creates and checks out a new Git branch in a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Target project identifier.
/// * `branch_name` - New branch name.
///
/// # Returns
/// Updated `GitStatusSummary`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn git_create_branch(
    state: State<'_, AppState>,
    project_id: String,
    branch_name: String,
) -> Result<GitStatusSummary, String> {
    state
        .workspace_service
        .git_create_branch(&project_id, &branch_name)
        .map_err(|e| e.to_string())
}

/// Lists project and global rule/memory files with estimated token overhead.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
///
/// # Returns
/// List of `RuleItem` entries.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn list_rules(
    state: State<'_, AppState>,
    project_id: String,
    agent_type: Option<AgentType>,
) -> Result<Vec<RuleItem>, String> {
    state
        .intelligence_service
        .list_rules(&project_id, agent_type)
        .map_err(|e| e.to_string())
}

/// Enables or disables a rule file non-destructively.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `rule_path` - Absolute path to the rule file.
/// * `enabled` - Desired enabled state.
///
/// # Returns
/// Updated `RuleItem`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn toggle_rule(
    state: State<'_, AppState>,
    rule_path: String,
    enabled: bool,
) -> Result<RuleItem, String> {
    state
        .intelligence_service
        .toggle_rule(&rule_path, enabled)
        .map_err(|e| e.to_string())
}

/// Lists MCP servers discovered for a project and global CLI configs.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
///
/// # Returns
/// List of `McpServerItem` entries.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn list_mcp_servers(
    state: State<'_, AppState>,
    project_id: String,
    agent_type: Option<AgentType>,
) -> Result<Vec<McpServerItem>, String> {
    state
        .intelligence_service
        .list_mcp_servers(&project_id, agent_type)
        .map_err(|e| e.to_string())
}

/// Enables or disables a named MCP server in its JSON config.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `source_path` - Path to the MCP config file.
/// * `server_name` - Server key name.
/// * `enabled` - Desired enabled state.
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn toggle_mcp_server(
    state: State<'_, AppState>,
    source_path: String,
    server_name: String,
    enabled: bool,
) -> Result<(), String> {
    state
        .intelligence_service
        .toggle_mcp_server(&source_path, &server_name, enabled)
        .map_err(|e| e.to_string())
}

/// Lists skills discovered in project and global skill folders.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
///
/// # Returns
/// List of `SkillItem` entries.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn list_skills(
    state: State<'_, AppState>,
    project_id: String,
    agent_type: Option<AgentType>,
) -> Result<Vec<SkillItem>, String> {
    state
        .intelligence_service
        .list_skills(&project_id, agent_type)
        .map_err(|e| e.to_string())
}

/// Queries available models dynamically from the installed CLI runtime (runs off the UI thread).
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `agent_type` - Target CLI agent runtime.
///
/// # Returns
/// Ordered list of model display names.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub async fn list_agent_models(
    state: State<'_, AppState>,
    agent_type: AgentType,
) -> Result<Vec<String>, String> {
    let service = Arc::clone(&state.intelligence_service);
    tauri::async_runtime::spawn_blocking(move || service.list_agent_models(agent_type))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Returns sanitized external issue tracker configuration for a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
///
/// # Returns
/// `TrackerConfigView`.
#[tauri::command]
pub fn get_tracker_config(state: State<'_, AppState>, project_id: String) -> TrackerConfigView {
    state.intelligence_service.get_tracker_config(&project_id)
}

/// Updates and persists external issue tracker connection settings for a project.
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
/// * `input` - Tracker configuration payload.
///
/// # Returns
/// Updated `TrackerConfigView`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn configure_issue_tracker(
    state: State<'_, AppState>,
    project_id: String,
    input: TrackerConfigInput,
) -> Result<TrackerConfigView, String> {
    state
        .intelligence_service
        .configure_issue_tracker(&project_id, input)
        .map_err(|e| e.to_string())
}

/// Lists issues from the configured external tracker for a project (runs off the UI thread).
///
/// # Args
/// * `state` - Managed `AppState`.
/// * `project_id` - Registered project identifier.
/// * `filter` - Optional search, assignee, issue type, release, and epic filter criteria.
///
/// # Returns
/// `IssueListResponse`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub async fn list_issues(
    state: State<'_, AppState>,
    project_id: String,
    filter: Option<IssueFilter>,
) -> Result<IssueListResponse, String> {
    let service = Arc::clone(&state.intelligence_service);
    let effective = filter.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || service.list_issues(&project_id, &effective))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Opens an external HTTP/HTTPS URL in the host operating system's default browser.
///
/// # Args
/// * `url` - Target URL (`http://` or `https://`).
///
/// # Returns
/// Unit on success.
///
/// # Errors
/// Returns an error string if the URL scheme is unsupported or the browser command fails.
#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("Only http:// and https:// URLs can be opened externally".to_string());
    }
    if trimmed.chars().any(|c| {
        c.is_whitespace() || matches!(c, '&' | '|' | '^' | '%' | ';' | '"' | '\'' | '`' | '<' | '>')
    }) {
        return Err("URL contains unsupported characters".to_string());
    }

    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(trimmed).status();

    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("cmd")
        .args(["/C", "start", "", trimmed])
        .status();

    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(trimmed).status();

    let status = status.map_err(|e| format!("Failed to open browser: {e}"))?;
    if !status.success() {
        return Err("Browser launch command exited with non-zero status".to_string());
    }
    Ok(())
}

/// Hands off a session to a newly spawned session using another CLI agent.
///
/// # Args
/// * `app` - Tauri app handle for PTY event emission.
/// * `state` - Managed `AppState`.
/// * `source_session_id` - Source session identifier.
/// * `target_agent` - Destination CLI agent.
/// * `note` - Optional focus note.
/// * `cols` - Terminal columns.
/// * `rows` - Terminal rows.
///
/// # Returns
/// `HandoffResult`.
///
/// # Errors
/// Returns an error string on failure.
#[tauri::command]
pub fn handoff_session(
    app: AppHandle,
    state: State<'_, AppState>,
    source_session_id: String,
    target_agent: AgentType,
    note: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
) -> Result<HandoffResult, String> {
    let (on_output, on_exit) = build_callbacks(app);
    state
        .intelligence_service
        .handoff_session(
            &source_session_id,
            target_agent,
            note.as_deref(),
            cols.unwrap_or(DEFAULT_HANDOFF_COLS),
            rows.unwrap_or(DEFAULT_HANDOFF_ROWS),
            on_output,
            on_exit,
        )
        .map_err(|e| e.to_string())
}
