use std::str::FromStr;

use agywarp_lib::domain::enums::{AgentType, SessionStatus, SessionTagColor};

#[test]
fn agent_type_round_trip() {
    for variant in [
        AgentType::Agy,
        AgentType::Claude,
        AgentType::Qwen,
        AgentType::Zsh,
    ] {
        let parsed = AgentType::from_str(variant.as_str()).expect("valid agent type");
        assert_eq!(parsed, variant);
    }
    assert!(AgentType::from_str("unknown").is_err());
}

#[test]
fn session_status_round_trip() {
    assert_eq!(
        SessionStatus::from_str(SessionStatus::Active.as_str()).unwrap(),
        SessionStatus::Active
    );
    assert_eq!(
        SessionStatus::from_str(SessionStatus::Sleeping.as_str()).unwrap(),
        SessionStatus::Sleeping
    );
    assert!(SessionStatus::from_str("paused").is_err());
}

#[test]
fn session_tag_color_round_trip() {
    for color in [
        SessionTagColor::Green,
        SessionTagColor::Red,
        SessionTagColor::Amber,
        SessionTagColor::Cyan,
        SessionTagColor::Purple,
    ] {
        let parsed = SessionTagColor::from_str(color.as_str()).expect("valid color");
        assert_eq!(parsed, color);
    }
    assert!(SessionTagColor::from_str("magenta").is_err());
}
