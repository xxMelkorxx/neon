use std::fs;

use neon_lib::domain::enums::AgentType;
use neon_lib::domain::ports::discovery::ProjectDiscoveryProvider;
use neon_lib::infrastructure::discovery::cli_discovery::CliProjectDiscovery;
use neon_lib::utils::path::encode_hyphen_project_path;

#[test]
fn discovers_projects_sessions_and_empty_detection() {
    let fake_home = std::env::temp_dir().join("neon_discovery_test");
    let _ = fs::remove_dir_all(&fake_home);

    let agy_proj = fake_home.join("Documents/MyProjects/sample-ai-repo");
    fs::create_dir_all(agy_proj.join(".agents")).unwrap();

    let qwen_proj = fake_home.join("custom-workspace/ahhu-tour.backend");
    fs::create_dir_all(&qwen_proj).unwrap();
    let encoded_qwen = encode_hyphen_project_path(&qwen_proj.to_string_lossy());
    let qwen_store = fake_home.join(".qwen/projects").join(encoded_qwen);
    fs::create_dir_all(&qwen_store).unwrap();

    let active_uuid = "1e3fbecb-9a4e-47c4-a0fd-c9cd5fcec998";
    let empty_uuid = "3afeaf07-3056-49b1-8d6c-510957204d59";
    fs::write(
        qwen_store.join(format!("{active_uuid}.jsonl")),
        "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"Fix auth refresh token race\"}}\n",
    )
    .unwrap();
    fs::create_dir_all(qwen_store.join(empty_uuid)).unwrap();

    let discovery = CliProjectDiscovery::with_home(fake_home.clone());
    let found = discovery.discover_projects().expect("discovery result");
    assert_eq!(found.len(), 2);
    assert!(found.iter().any(|p| p.name == "ahhu-tour.backend" && p.session_count == 2));

    let sessions = discovery
        .discover_project_sessions(&qwen_proj.to_string_lossy())
        .expect("project sessions");
    assert_eq!(sessions.len(), 2);
    let active = sessions.iter().find(|s| s.external_uuid == active_uuid).unwrap();
    let empty = sessions.iter().find(|s| s.external_uuid == empty_uuid).unwrap();
    assert_eq!(active.title.as_deref(), Some("Fix auth refresh token race"));
    assert!(!active.is_empty);
    assert!(empty.is_empty);

    discovery
        .delete_cli_session(&qwen_proj.to_string_lossy(), AgentType::Qwen, empty_uuid)
        .unwrap();
    let after = discovery
        .discover_project_sessions(&qwen_proj.to_string_lossy())
        .unwrap();
    assert_eq!(after.len(), 1);

    let _ = fs::remove_dir_all(&fake_home);
}

#[test]
fn discovers_agy_sessions_from_conversation_summaries_db() {
    let fake_home = std::env::temp_dir().join("neon_agy_discovery_test");
    let _ = fs::remove_dir_all(&fake_home);

    let project_dir = fake_home.join("work/ahhu-tour.backend");
    fs::create_dir_all(&project_dir).unwrap();

    let agy_root = fake_home.join(".gemini/antigravity-cli");
    let conv_dir = agy_root.join("conversations");
    fs::create_dir_all(&conv_dir).unwrap();

    let active_id = "41560e0c-7190-45ad-9838-5dc1753d533e";
    let empty_id = "00000000-0000-4000-8000-000000000001";
    fs::write(conv_dir.join(format!("{active_id}.db")), "sqlite-bytes").unwrap();
    fs::write(conv_dir.join(format!("{empty_id}.db")), "").unwrap();

    let db_path = agy_root.join("conversation_summaries.db");
    let conn = rusqlite::Connection::open(&db_path).unwrap();
    conn.execute_batch(
        "CREATE TABLE conversation_summaries (
            conversation_id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT '',
            step_count INTEGER NOT NULL DEFAULT 0,
            last_user_input_step_index INTEGER NOT NULL DEFAULT -1,
            last_modified_time TEXT NOT NULL,
            workspace_uris TEXT NOT NULL,
            parent_conversation_id TEXT NOT NULL DEFAULT ''
        );",
    )
    .unwrap();

    let posix_dir = project_dir.to_string_lossy().replace('\\', "/");
    let file_uri = if posix_dir.starts_with('/') {
        format!("file://{posix_dir}")
    } else {
        format!("file:///{posix_dir}")
    };
    let ws_json = serde_json::to_string(&vec![file_uri]).unwrap();
    conn.execute(
        "INSERT INTO conversation_summaries VALUES (?1, ?2, ?3, ?4, ?5, ?6, '')",
        rusqlite::params![active_id, "Multi-split Feature", 12, 5, "2026-11-27 16:54:00+00:00", ws_json],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO conversation_summaries VALUES (?1, '', 0, -1, '2026-11-27 16:00:00+00:00', ?2, '')",
        rusqlite::params![empty_id, ws_json],
    )
    .unwrap();
    drop(conn);

    let discovery = CliProjectDiscovery::with_home(fake_home.clone());
    let projects = discovery.discover_projects().unwrap();
    assert!(projects
        .iter()
        .any(|p| p.name == "ahhu-tour.backend" && p.agents.contains(&AgentType::Agy)));

    let sessions = discovery
        .discover_project_sessions(&project_dir.to_string_lossy())
        .unwrap();
    assert_eq!(sessions.len(), 2);
    let found_active = sessions.iter().find(|s| s.external_uuid == active_id).unwrap();
    let found_empty = sessions.iter().find(|s| s.external_uuid == empty_id).unwrap();
    assert_eq!(found_active.title.as_deref(), Some("Multi-split Feature"));
    assert!(!found_active.is_empty);
    assert!(found_empty.is_empty);

    let _ = fs::remove_dir_all(&fake_home);
}
