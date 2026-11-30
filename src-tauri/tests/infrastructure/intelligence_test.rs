use std::fs;

use agywarp_lib::config::schema::IntegrationsSection;
use agywarp_lib::domain::enums::{AgentType, IssueTrackerKind};
use agywarp_lib::domain::models::{IssueFilter, TrackerConfigInput};
use agywarp_lib::domain::ports::intelligence::AgentIntelligenceProvider;
use agywarp_lib::domain::ports::issue_tracker::IssueTrackerProvider;
use agywarp_lib::infrastructure::integrations::cli_tracker::ConfiguredIssueTrackerProvider;
use agywarp_lib::infrastructure::intelligence::local_intelligence::{
    parse_agy_models_output, LocalIntelligenceProvider,
};

#[test]
fn local_intelligence_lists_and_toggles_rules_mcp_and_skills() {
    let root = std::env::temp_dir().join("agywarp_local_intelligence_test");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(root.join(".agents/rules")).unwrap();
    fs::create_dir_all(root.join(".agents/skills/demo-skill")).unwrap();

    fs::write(root.join("AGENTS.md"), "# Project Rules\nFollow strict layers.").unwrap();
    fs::write(
        root.join(".mcp.json"),
        r#"{ "mcpServers": { "demo": { "command": "npx", "args": ["-y", "demo-mcp"] } } }"#,
    )
    .unwrap();
    fs::write(
        root.join(".agents/skills/demo-skill/SKILL.md"),
        "---\nname: demo-skill\ndescription: Demo skill description\n---\nBody",
    )
    .unwrap();

    let prov = LocalIntelligenceProvider::new();

    let rules = prov.list_rules(&root, Some(AgentType::Agy)).unwrap();
    let agents_rule = rules.iter().find(|r| r.name == "AGENTS.md").unwrap();
    assert!(agents_rule.enabled);
    assert!(agents_rule.estimated_tokens > 0);
    assert!(rules.iter().all(|r| r.name != "CLAUDE.md"));

    let disabled = prov
        .toggle_rule(std::path::Path::new(&agents_rule.path), false)
        .unwrap();
    assert!(!disabled.enabled);
    assert!(disabled.path.ends_with(".disabled"));

    let reenabled = prov
        .toggle_rule(std::path::Path::new(&disabled.path), true)
        .unwrap();
    assert!(reenabled.enabled);
    assert!(!reenabled.path.ends_with(".disabled"));

    let servers = prov.list_mcp_servers(&root, Some(AgentType::Agy)).unwrap();
    let demo = servers.iter().find(|s| s.name == "demo").unwrap();
    assert!(demo.enabled);
    prov.toggle_mcp_server(std::path::Path::new(&demo.source_path), "demo", false)
        .unwrap();
    let servers_after = prov.list_mcp_servers(&root, Some(AgentType::Agy)).unwrap();
    let demo_after = servers_after.iter().find(|s| s.name == "demo").unwrap();
    assert!(!demo_after.enabled);

    let skills = prov.list_skills(&root, Some(AgentType::Agy)).unwrap();
    let demo_skill = skills.iter().find(|s| s.name == "demo-skill").unwrap();
    assert_eq!(demo_skill.description, "Demo skill description");
    assert_eq!(demo_skill.invocation, "/demo-skill");

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn unconfigured_issue_tracker_is_scoped_per_project() {
    let tracker = ConfiguredIssueTrackerProvider::new(IntegrationsSection::default(), None);
    assert_eq!(tracker.provider_kind("proj-a"), IssueTrackerKind::None);
    assert!(!tracker.is_configured("proj-a"));
    assert!(tracker
        .list_issues("proj-a", &IssueFilter::default())
        .unwrap()
        .is_empty());

    let cfg = tracker
        .update_config(
            "proj-a",
            TrackerConfigInput {
                tracker_kind: IssueTrackerKind::Jira,
                base_url: "https://jira.example.com".to_string(),
                project_key: "PROJ".to_string(),
                email: String::new(),
                api_token: Some("pat-secret".to_string()),
            },
        )
        .unwrap();
    assert!(cfg.configured);
    assert!(tracker.is_configured("proj-a"));
    assert!(!tracker.is_configured("proj-b"));
}

#[test]
fn parses_and_deduplicates_agy_models_output() {
    let sample = "\r⠋ Fetching available models...\rgemini-4-neon-high             Gemini 4 Neon (High)\n\
                  gemini-4-neon-medium           Gemini 4 Neon (Medium)\n\
                  gemini-pro-orchestrator-neon   Orchestrator (Neon)\n\
                  gpt-oss-120b-medium            GPT-OSS 120B (Medium)\n";
    let parsed = parse_agy_models_output(sample);
    assert_eq!(
        parsed,
        vec!["Gemini 4 Neon", "Orchestrator (Neon)", "GPT-OSS 120B"]
    );
}
