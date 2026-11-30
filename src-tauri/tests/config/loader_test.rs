use agywarp_lib::config::loader::parse_config_str;
use agywarp_lib::domain::enums::{AgentType, ThemeId};

#[test]
fn parses_grouped_yaml_config() {
    let yaml = r#"
app:
  theme: cyber_violet
  auto_cleanup_sessions: false
terminal:
  font_size: 14
  copy_on_select: true
sessions:
  default_agent: agy
  auto_sleep_minutes: 15
"#;

    let cfg = parse_config_str(yaml).expect("valid config");
    assert_eq!(cfg.app.theme, ThemeId::CyberViolet);
    assert!(!cfg.app.auto_cleanup_sessions);
    assert_eq!(cfg.terminal.font_size, 14);
    assert_eq!(cfg.sessions.default_agent, AgentType::Agy);
    assert_eq!(cfg.sessions.auto_sleep_minutes, 15);
}

#[test]
fn rejects_zero_auto_sleep_minutes() {
    let yaml = r#"
sessions:
  auto_sleep_minutes: 0
"#;
    assert!(parse_config_str(yaml).is_err());
}
