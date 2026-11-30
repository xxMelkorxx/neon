use std::path::Path;

use chrono::Utc;

use agywarp_lib::config::schema::AgentProfileConfig;
use agywarp_lib::domain::enums::{AgentMode, AgentType, EffortLevel, SessionStatus};
use agywarp_lib::domain::models::Session;
use agywarp_lib::domain::ports::agent::AgentAdapter;
use agywarp_lib::infrastructure::adapters::agy::AgyAdapter;
use agywarp_lib::infrastructure::adapters::shell::ShellAdapter;

fn sample_session(agent_type: AgentType, uuid: Option<&str>) -> Session {
    let now = Utc::now();
    Session {
        id: "s1".to_string(),
        project_id: "p1".to_string(),
        name: "Test".to_string(),
        agent_type,
        external_uuid: uuid.map(String::from),
        status: SessionStatus::Active,
        tag_color: None,
        pinned: false,
        is_empty: false,
        model: Some("Gemini 4 Neon".to_string()),
        effort: EffortLevel::High,
        mode: AgentMode::Plan,
        last_active_at: now,
        created_at: now,
    }
}

#[test]
fn agy_adapter_builds_resume_command_with_flags() {
    let adapter = AgyAdapter::new(AgentProfileConfig::default_for(AgentType::Agy));
    let session = sample_session(AgentType::Agy, Some("abc-123"));

    let cmd = adapter
        .build_resume_command(Path::new("/tmp/project"), &session)
        .expect("resume cmd");

    assert_eq!(cmd.program, "agy");
    assert_eq!(
        cmd.args,
        vec![
            "--resume",
            "abc-123",
            "--model",
            "Gemini 4 Neon",
            "--effort",
            "high",
            "--mode",
            "plan"
        ]
    );
}

#[test]
fn shell_adapter_builds_login_shell_command() {
    let adapter = ShellAdapter::new(AgentProfileConfig::default_for(AgentType::Zsh));
    let session = sample_session(AgentType::Zsh, None);

    let cmd = adapter
        .build_spawn_command(Path::new("/tmp/project"), &session)
        .expect("spawn cmd");
    assert_eq!(cmd.program, "/bin/zsh");
    assert_eq!(cmd.args, vec!["-l"]);
}
