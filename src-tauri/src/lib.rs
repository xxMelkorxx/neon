pub mod application;
pub mod config;
pub mod domain;
pub mod infrastructure;
pub mod presentation;
pub mod utils;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use crate::application::intelligence_service::IntelligenceService;
use crate::application::project_service::ProjectService;
use crate::application::session_service::SessionService;
use crate::application::workspace_service::WorkspaceService;
use crate::config::loader::load_config_from_path;
use crate::domain::enums::AgentType;
use crate::domain::ports::agent::AgentAdapter;
use crate::infrastructure::adapters::agy::AgyAdapter;
use crate::infrastructure::adapters::generic_cli::GenericCliAdapter;
use crate::infrastructure::adapters::shell::ShellAdapter;
use crate::infrastructure::discovery::cli_discovery::CliProjectDiscovery;
use crate::infrastructure::fs::local_fs::LocalFileSystemProvider;
use crate::infrastructure::git::cli_git::CliGitProvider;
use crate::infrastructure::integrations::cli_tracker::ConfiguredIssueTrackerProvider;
use crate::infrastructure::intelligence::local_intelligence::LocalIntelligenceProvider;
use crate::infrastructure::monitor::sysinfo_monitor::SysinfoMonitor;
use crate::infrastructure::persistence::sqlite::connection::SqliteDatabase;
use crate::infrastructure::persistence::sqlite::project_repo::SqliteProjectRepository;
use crate::infrastructure::persistence::sqlite::session_repo::SqliteSessionRepository;
use crate::infrastructure::pty::portable::PortablePtyProvider;
use crate::presentation::state::AppState;

const APP_DIR_NAME: &str = "neon";
const CONFIG_FILE_NAME: &str = "config.yaml";
const DB_FILE_NAME: &str = "state.db";
const TRACKER_CREDENTIALS_FILE: &str = "tracker_credentials.json";

fn resolve_app_data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_DIR_NAME)
}

/// Initializes dependency-injected state and launches the Tauri v2 desktop application.
pub fn run() {
    let _ = crate::utils::path::hydrate_login_shell_path();
    let data_dir = resolve_app_data_dir();
    let config_path = data_dir.join(CONFIG_FILE_NAME);
    let db_path = data_dir.join(DB_FILE_NAME);

    let config = load_config_from_path(&config_path).unwrap_or_default();
    let db = SqliteDatabase::open(&db_path).expect("failed to initialize SQLite database");

    let project_repo = Arc::new(SqliteProjectRepository::new(db.clone()));
    let session_repo = Arc::new(SqliteSessionRepository::new(db));
    let pty_provider = Arc::new(PortablePtyProvider::new());
    let monitor = Arc::new(SysinfoMonitor::new());

    let mut adapters: HashMap<AgentType, Arc<dyn AgentAdapter>> = HashMap::new();
    adapters.insert(
        AgentType::Agy,
        Arc::new(AgyAdapter::new(config.agent_profile(AgentType::Agy))),
    );
    adapters.insert(
        AgentType::Claude,
        Arc::new(GenericCliAdapter::new(
            AgentType::Claude,
            config.agent_profile(AgentType::Claude),
        )),
    );
    adapters.insert(
        AgentType::Qwen,
        Arc::new(GenericCliAdapter::new(
            AgentType::Qwen,
            config.agent_profile(AgentType::Qwen),
        )),
    );
    adapters.insert(
        AgentType::Zsh,
        Arc::new(ShellAdapter::new(config.agent_profile(AgentType::Zsh))),
    );

    let discovery = Arc::new(CliProjectDiscovery::new());
    let project_service = Arc::new(ProjectService::new(
        project_repo.clone(),
        discovery.clone(),
        config.clone(),
    ));
    let session_service = Arc::new(SessionService::new(
        project_repo.clone(),
        session_repo.clone(),
        pty_provider,
        adapters.clone(),
        discovery,
        monitor,
        config.clone(),
    ));
    let workspace_service = Arc::new(WorkspaceService::new(
        project_repo.clone(),
        session_repo.clone(),
        Arc::new(LocalFileSystemProvider::new()),
        Arc::new(CliGitProvider::new()),
        adapters,
    ));
    let tracker_creds_path = data_dir.join(TRACKER_CREDENTIALS_FILE);
    let intelligence_service = Arc::new(IntelligenceService::new(
        project_repo,
        session_repo,
        session_service.clone(),
        Arc::new(LocalIntelligenceProvider::new()),
        Arc::new(ConfiguredIssueTrackerProvider::new(
            config.integrations.clone(),
            Some(tracker_creds_path),
        )),
    ));

    // Reset any sessions left as `Active` from a previous run or crash.
    let _ = session_service.sleep_all_active_sessions();
    let shutdown_session_service = Arc::clone(&session_service);

    let state = AppState {
        config,
        project_service,
        session_service,
        workspace_service,
        intelligence_service,
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            presentation::commands::get_config,
            presentation::commands::list_projects,
            presentation::commands::discover_projects,
            presentation::commands::detect_installed_agents,
            presentation::commands::pick_directory,
            presentation::commands::pick_file,
            presentation::commands::add_project,
            presentation::commands::delete_project,
            presentation::commands::list_sessions,
            presentation::commands::create_session,
            presentation::commands::open_quick_terminal,
            presentation::commands::close_quick_terminal,
            presentation::commands::delete_session,
            presentation::commands::delete_empty_sessions,
            presentation::commands::sleep_session,
            presentation::commands::hibernate_idle_sessions,
            presentation::commands::wake_session,
            presentation::commands::pty_write,
            presentation::commands::pty_resize,
            presentation::commands::update_session_meta,
            presentation::commands::get_session_snapshot,
            presentation::commands::check_session_proxy_stale,
            presentation::commands::get_runtime_metrics,
            presentation::commands::save_clipboard_image,
            presentation::commands::list_project_files,
            presentation::commands::read_project_file,
            presentation::commands::write_project_file,
            presentation::commands::rename_project_entry,
            presentation::commands::delete_project_entry,
            presentation::commands::reveal_project_entry,
            presentation::commands::list_brain_files,
            presentation::commands::read_brain_file,
            presentation::commands::write_brain_file,
            presentation::commands::delete_brain_entry,
            presentation::commands::rename_brain_entry,
            presentation::commands::reveal_brain_entry,
            presentation::commands::git_status,
            presentation::commands::git_checkout,
            presentation::commands::git_create_branch,
            presentation::commands::list_rules,
            presentation::commands::toggle_rule,
            presentation::commands::list_mcp_servers,
            presentation::commands::toggle_mcp_server,
            presentation::commands::list_skills,
            presentation::commands::list_agent_models,
            presentation::commands::get_tracker_config,
            presentation::commands::configure_issue_tracker,
            presentation::commands::list_issues,
            presentation::commands::open_external_url,
            presentation::commands::handoff_session,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Neon Tauri application");

    app.run(move |_app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }) {
            let _ = shutdown_session_service.sleep_all_active_sessions();
        }
    });
}
