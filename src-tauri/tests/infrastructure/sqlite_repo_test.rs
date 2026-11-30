use chrono::Utc;

use agywarp_lib::domain::enums::{AgentMode, AgentType, EffortLevel, SessionStatus, SessionTagColor};
use agywarp_lib::domain::models::{Project, Session, SessionSnapshot};
use agywarp_lib::domain::ports::repository::{ProjectRepository, SessionRepository};
use agywarp_lib::infrastructure::persistence::sqlite::connection::SqliteDatabase;
use agywarp_lib::infrastructure::persistence::sqlite::project_repo::SqliteProjectRepository;
use agywarp_lib::infrastructure::persistence::sqlite::session_repo::SqliteSessionRepository;

#[test]
fn sqlite_repositories_crud_and_snapshot() {
    let db = SqliteDatabase::open_in_memory().expect("in-memory db");
    let project_repo = SqliteProjectRepository::new(db.clone());
    let session_repo = SqliteSessionRepository::new(db);

    let now = Utc::now();
    let project = Project {
        id: "proj-1".to_string(),
        name: "ai-app".to_string(),
        path: "/tmp/ai-app".to_string(),
        default_agent: AgentType::Agy,
        sort_order: 0,
        created_at: now,
    };
    project_repo.create(&project).unwrap();
    assert_eq!(project_repo.list().unwrap().len(), 1);

    let mut session = Session {
        id: "sess-1".to_string(),
        project_id: "proj-1".to_string(),
        name: "Main Session".to_string(),
        agent_type: AgentType::Agy,
        external_uuid: Some("uuid-123".to_string()),
        status: SessionStatus::Active,
        tag_color: Some(SessionTagColor::Green),
        pinned: true,
        is_empty: false,
        model: Some("Gemini 4 Neon".to_string()),
        effort: EffortLevel::Medium,
        mode: AgentMode::Auto,
        last_active_at: now,
        created_at: now,
    };
    session_repo.create(&session).unwrap();

    session.status = SessionStatus::Sleeping;
    session.tag_color = Some(SessionTagColor::Red);
    session_repo.update(&session).unwrap();

    let loaded = session_repo.get_by_id("sess-1").unwrap();
    assert_eq!(loaded.status, SessionStatus::Sleeping);
    assert_eq!(loaded.tag_color, Some(SessionTagColor::Red));
    assert!(loaded.pinned);

    let snap = SessionSnapshot {
        session_id: "sess-1".to_string(),
        scrollback_text: "last line".to_string(),
        updated_at: now,
    };
    session_repo.save_snapshot(&snap).unwrap();
    let loaded_snap = session_repo.get_snapshot("sess-1").unwrap().unwrap();
    assert_eq!(loaded_snap.scrollback_text, "last line");
}
