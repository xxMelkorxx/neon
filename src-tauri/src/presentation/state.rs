use std::sync::Arc;

use crate::application::intelligence_service::IntelligenceService;
use crate::application::project_service::ProjectService;
use crate::application::session_service::SessionService;
use crate::application::workspace_service::WorkspaceService;
use crate::config::schema::AppConfig;

/// Dependency-injected application state managed by Tauri.
pub struct AppState {
    pub config: AppConfig,
    pub project_service: Arc<ProjectService>,
    pub session_service: Arc<SessionService>,
    pub workspace_service: Arc<WorkspaceService>,
    pub intelligence_service: Arc<IntelligenceService>,
}
