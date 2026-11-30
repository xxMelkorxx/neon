use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::Utc;

use agywarp_lib::application::session_service::SessionService;
use agywarp_lib::config::schema::AppConfig;
use agywarp_lib::domain::enums::{AgentType, SessionStatus, SessionTagColor};
use agywarp_lib::domain::errors::DomainError;
use agywarp_lib::domain::models::{
    CommandSpec, DiscoveredProject, DiscoveredSession, Project, Session, SessionSnapshot,
};
use agywarp_lib::domain::ports::agent::AgentAdapter;
use agywarp_lib::domain::ports::discovery::ProjectDiscoveryProvider;
use agywarp_lib::domain::ports::monitor::ResourceMonitor;
use agywarp_lib::domain::ports::pty::{PtyExitCallback, PtyOutputCallback, PtyProvider};
use agywarp_lib::domain::ports::repository::{ProjectRepository, SessionRepository};

#[derive(Default)]
struct MockProjectRepo {
    projects: Mutex<HashMap<String, Project>>,
}

impl ProjectRepository for MockProjectRepo {
    fn create(&self, project: &Project) -> Result<Project, DomainError> {
        self.projects
            .lock()
            .unwrap()
            .insert(project.id.clone(), project.clone());
        Ok(project.clone())
    }
    fn list(&self) -> Result<Vec<Project>, DomainError> {
        Ok(self.projects.lock().unwrap().values().cloned().collect())
    }
    fn get_by_id(&self, project_id: &str) -> Result<Project, DomainError> {
        self.projects
            .lock()
            .unwrap()
            .get(project_id)
            .cloned()
            .ok_or_else(|| DomainError::NotFound(project_id.to_string()))
    }
    fn delete(&self, project_id: &str) -> Result<(), DomainError> {
        self.projects.lock().unwrap().remove(project_id);
        Ok(())
    }
}

#[derive(Default)]
struct MockSessionRepo {
    sessions: Mutex<HashMap<String, Session>>,
    snapshots: Mutex<HashMap<String, SessionSnapshot>>,
}

impl SessionRepository for MockSessionRepo {
    fn create(&self, session: &Session) -> Result<Session, DomainError> {
        self.sessions
            .lock()
            .unwrap()
            .insert(session.id.clone(), session.clone());
        Ok(session.clone())
    }
    fn list_by_project(&self, project_id: &str) -> Result<Vec<Session>, DomainError> {
        Ok(self
            .sessions
            .lock()
            .unwrap()
            .values()
            .filter(|s| s.project_id == project_id)
            .cloned()
            .collect())
    }
    fn list_all(&self) -> Result<Vec<Session>, DomainError> {
        Ok(self.sessions.lock().unwrap().values().cloned().collect())
    }
    fn get_by_id(&self, session_id: &str) -> Result<Session, DomainError> {
        self.sessions
            .lock()
            .unwrap()
            .get(session_id)
            .cloned()
            .ok_or_else(|| DomainError::NotFound(session_id.to_string()))
    }
    fn update(&self, session: &Session) -> Result<Session, DomainError> {
        self.sessions
            .lock()
            .unwrap()
            .insert(session.id.clone(), session.clone());
        Ok(session.clone())
    }
    fn delete(&self, session_id: &str) -> Result<(), DomainError> {
        self.sessions.lock().unwrap().remove(session_id);
        Ok(())
    }
    fn save_snapshot(&self, snapshot: &SessionSnapshot) -> Result<(), DomainError> {
        self.snapshots
            .lock()
            .unwrap()
            .insert(snapshot.session_id.clone(), snapshot.clone());
        Ok(())
    }
    fn get_snapshot(&self, session_id: &str) -> Result<Option<SessionSnapshot>, DomainError> {
        Ok(self.snapshots.lock().unwrap().get(session_id).cloned())
    }
}

#[derive(Default)]
struct MockPtyProvider {
    spawned: Mutex<Vec<(String, CommandSpec)>>,
    killed: Mutex<Vec<String>>,
}

impl PtyProvider for MockPtyProvider {
    fn spawn(
        &self,
        session_id: &str,
        spec: &CommandSpec,
        _cols: u16,
        _rows: u16,
        _on_output: PtyOutputCallback,
        _on_exit: PtyExitCallback,
    ) -> Result<Option<u32>, DomainError> {
        self.spawned
            .lock()
            .unwrap()
            .push((session_id.to_string(), spec.clone()));
        Ok(Some(4242))
    }
    fn write(&self, _session_id: &str, _data: &str) -> Result<(), DomainError> {
        Ok(())
    }
    fn resize(&self, _session_id: &str, _cols: u16, _rows: u16) -> Result<(), DomainError> {
        Ok(())
    }
    fn kill(&self, session_id: &str) -> Result<(), DomainError> {
        self.killed.lock().unwrap().push(session_id.to_string());
        Ok(())
    }
    fn get_pid(&self, _session_id: &str) -> Option<u32> {
        Some(4242)
    }
}

struct MockAgyAdapter;
impl AgentAdapter for MockAgyAdapter {
    fn agent_type(&self) -> AgentType {
        AgentType::Agy
    }
    fn build_spawn_command(
        &self,
        project_path: &Path,
        _session: &Session,
    ) -> Result<CommandSpec, DomainError> {
        Ok(CommandSpec {
            program: "agy".to_string(),
            args: vec![],
            cwd: project_path.to_path_buf(),
            env: HashMap::new(),
        })
    }
    fn build_resume_command(
        &self,
        project_path: &Path,
        session: &Session,
    ) -> Result<CommandSpec, DomainError> {
        Ok(CommandSpec {
            program: "agy".to_string(),
            args: vec![
                "--resume".to_string(),
                session.external_uuid.clone().unwrap_or_default(),
            ],
            cwd: project_path.to_path_buf(),
            env: HashMap::new(),
        })
    }
    fn session_storage_dir(&self, _external_uuid: &str) -> Option<PathBuf> {
        None
    }
    fn disk_usage_bytes(&self, _external_uuid: &str) -> u64 {
        2048
    }
}

struct MockMonitor;
impl ResourceMonitor for MockMonitor {
    fn process_tree_memory_mb(&self, _pid: u32) -> u64 {
        48
    }
    fn is_uuid_open_externally(&self, _uuid: &str, _ignore_pid: Option<u32>) -> bool {
        false
    }
}

struct MockDiscovery;
impl ProjectDiscoveryProvider for MockDiscovery {
    fn discover_projects(&self) -> Result<Vec<DiscoveredProject>, DomainError> {
        Ok(vec![])
    }
    fn discover_project_sessions(
        &self,
        _project_path: &str,
    ) -> Result<Vec<DiscoveredSession>, DomainError> {
        Ok(vec![])
    }
    fn detect_installed_agents(&self) -> Vec<AgentType> {
        vec![AgentType::Agy]
    }
    fn purge_cli_session_dirs(&self, _project_path: &str) -> Result<(), DomainError> {
        Ok(())
    }
    fn delete_cli_session(
        &self,
        _project_path: &str,
        _agent_type: AgentType,
        _external_uuid: &str,
    ) -> Result<(), DomainError> {
        Ok(())
    }
}

#[test]
fn session_lifecycle_spawn_sleep_and_wake() {
    let project_repo = Arc::new(MockProjectRepo::default());
    project_repo
        .create(&Project {
            id: "p1".to_string(),
            name: "ai-app".to_string(),
            path: "/tmp/ai-app".to_string(),
            default_agent: AgentType::Agy,
            sort_order: 0,
            created_at: Utc::now(),
        })
        .unwrap();

    let session_repo = Arc::new(MockSessionRepo::default());
    let pty = Arc::new(MockPtyProvider::default());
    let mut adapters: HashMap<AgentType, Arc<dyn AgentAdapter>> = HashMap::new();
    adapters.insert(AgentType::Agy, Arc::new(MockAgyAdapter));

    let service = SessionService::new(
        project_repo,
        session_repo,
        pty.clone(),
        adapters,
        Arc::new(MockDiscovery),
        Arc::new(MockMonitor),
        AppConfig::default(),
    );

    let noop_out: PtyOutputCallback = Arc::new(|_, _| {});
    let noop_exit: PtyExitCallback = Arc::new(|_, _| {});

    let created = service
        .create_and_spawn(
            "p1",
            "Design Session",
            AgentType::Agy,
            120,
            40,
            noop_out.clone(),
            noop_exit.clone(),
        )
        .unwrap();
    assert_eq!(created.status, SessionStatus::Active);
    assert_eq!(pty.spawned.lock().unwrap().len(), 1);

    let tagged = service
        .update_metadata(
            &created.id,
            None,
            Some(Some(SessionTagColor::Green)),
            Some(true),
            Some(Some("ext-uuid-99".to_string())),
            None,
            None,
            None,
        )
        .unwrap();
    assert_eq!(tagged.tag_color, Some(SessionTagColor::Green));
    assert!(tagged.pinned);

    let slept = service.sleep_session(&created.id, "line 1\nline 2").unwrap();
    assert_eq!(slept.status, SessionStatus::Sleeping);
    assert_eq!(pty.killed.lock().unwrap().len(), 1);
    assert_eq!(
        service.get_snapshot(&created.id).unwrap().unwrap().scrollback_text,
        "line 1\nline 2"
    );

    let woke = service
        .wake_session(&created.id, 120, 40, noop_out, noop_exit)
        .unwrap();
    assert_eq!(woke.status, SessionStatus::Active);
    let spawns = pty.spawned.lock().unwrap();
    assert_eq!(spawns.len(), 2);
    assert_eq!(spawns[1].1.args, vec!["--resume", "ext-uuid-99"]);
}
