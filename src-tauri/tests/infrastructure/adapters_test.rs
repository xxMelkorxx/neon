use std::path::Path;

use chrono::Utc;

use neon_lib::config::schema::AgentProfileConfig;
use neon_lib::domain::enums::{AgentMode, AgentType, EffortLevel, SessionStatus};
use neon_lib::domain::models::Session;
use neon_lib::domain::ports::agent::AgentAdapter;
use neon_lib::infrastructure::adapters::agy::{extract_socks5h_proxy, AgyAdapter};
use neon_lib::infrastructure::adapters::shell::ShellAdapter;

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
    #[cfg(windows)]
    {
        assert!(
            cmd.program.eq_ignore_ascii_case("pwsh.exe")
                || cmd.program.eq_ignore_ascii_case("powershell.exe")
        );
        assert_eq!(cmd.args, vec!["-NoLogo"]);
    }
    #[cfg(not(windows))]
    {
        assert_eq!(cmd.program, "/bin/zsh");
        assert_eq!(cmd.args, vec!["-l"]);
    }
}

#[test]
fn extracts_and_converts_socks5_proxy_from_ps_output() {
    let ps = "user 1234 0.1 0.2 vpn --listen \"socks5://127.0.0.1:10808\" --mode auto\n";
    assert_eq!(
        extract_socks5h_proxy(ps).as_deref(),
        Some("socks5h://127.0.0.1:10808")
    );
    assert_eq!(extract_socks5h_proxy("user 1234 no proxy here"), None);
}
