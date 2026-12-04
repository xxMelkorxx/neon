use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::domain::enums::{AgentMode, AgentType, EffortLevel, IssueTrackerKind, ThemeId};
use crate::domain::errors::DomainError;

const DEFAULT_FONT_FAMILY: &str = "JetBrains Mono, SF Mono, Menlo, Monaco, Consolas, monospace";
const DEFAULT_FONT_SIZE: u16 = 13;
const DEFAULT_SCROLLBACK_LINES: usize = 10_000;
const DEFAULT_RESIZE_DEBOUNCE_MS: u64 = 40;
const DEFAULT_AUTO_SLEEP_ENABLED: bool = false;
const DEFAULT_AUTO_SLEEP_MINUTES: u64 = 60;
const DEFAULT_IDLE_CHECK_INTERVAL_SEC: u64 = 30;
const DEFAULT_SNAPSHOT_MAX_BYTES: usize = 131_072;

/// Root grouped configuration loaded from `config.yaml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct AppConfig {
    pub app: AppSection,
    pub terminal: TerminalSection,
    pub sessions: SessionsSection,
    pub agents: HashMap<AgentType, AgentProfileConfig>,
    pub integrations: IntegrationsSection,
}

impl AppConfig {
    /// Validates configuration invariants and bounds.
    ///
    /// # Returns
    /// Unit if all configuration sections are valid.
    ///
    /// # Errors
    /// Returns `DomainError::Config` if any numeric limit or required field is invalid.
    pub fn validate(&self) -> Result<(), DomainError> {
        if self.terminal.font_size < 8 || self.terminal.font_size > 36 {
            return Err(DomainError::Config(
                "terminal.font_size must be between 8 and 36".to_string(),
            ));
        }
        if self.sessions.auto_sleep_minutes == 0 {
            return Err(DomainError::Config(
                "sessions.auto_sleep_minutes must be greater than 0".to_string(),
            ));
        }
        if self.sessions.snapshot_max_bytes == 0 {
            return Err(DomainError::Config(
                "sessions.snapshot_max_bytes must be greater than 0".to_string(),
            ));
        }
        Ok(())
    }

    /// Returns the configured profile for the given agent, or a sensible default.
    ///
    /// # Args
    /// * `agent_type` - Target CLI agent type.
    ///
    /// # Returns
    /// `AgentProfileConfig` for the requested agent.
    pub fn agent_profile(&self, agent_type: AgentType) -> AgentProfileConfig {
        self.agents
            .get(&agent_type)
            .cloned()
            .unwrap_or_else(|| AgentProfileConfig::default_for(agent_type))
    }
}

/// Top-level application appearance and retention settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSection {
    pub theme: ThemeId,
    pub auto_cleanup_sessions: bool,
}

impl Default for AppSection {
    fn default() -> Self {
        Self {
            theme: ThemeId::NeonTeal,
            auto_cleanup_sessions: false,
        }
    }
}

/// Terminal rendering and interaction settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TerminalSection {
    pub font_family: String,
    pub font_size: u16,
    pub copy_on_select: bool,
    pub scrollback_lines: usize,
    pub resize_debounce_ms: u64,
}

impl Default for TerminalSection {
    fn default() -> Self {
        Self {
            font_family: DEFAULT_FONT_FAMILY.to_string(),
            font_size: DEFAULT_FONT_SIZE,
            copy_on_select: true,
            scrollback_lines: DEFAULT_SCROLLBACK_LINES,
            resize_debounce_ms: DEFAULT_RESIZE_DEBOUNCE_MS,
        }
    }
}

/// Session lifecycle and hibernation settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SessionsSection {
    pub default_agent: AgentType,
    pub auto_sleep_enabled: bool,
    pub auto_sleep_minutes: u64,
    pub idle_check_interval_sec: u64,
    pub snapshot_max_bytes: usize,
}

impl Default for SessionsSection {
    fn default() -> Self {
        Self {
            default_agent: AgentType::Agy,
            auto_sleep_enabled: DEFAULT_AUTO_SLEEP_ENABLED,
            auto_sleep_minutes: DEFAULT_AUTO_SLEEP_MINUTES,
            idle_check_interval_sec: DEFAULT_IDLE_CHECK_INTERVAL_SEC,
            snapshot_max_bytes: DEFAULT_SNAPSHOT_MAX_BYTES,
        }
    }
}

/// External tracker and third-party integration settings loaded from `config.yaml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct IntegrationsSection {
    pub tracker_kind: IssueTrackerKind,
    pub base_url: String,
    pub project_key: String,
    pub api_token_env: String,
    pub email_env: String,
}

impl Default for IntegrationsSection {
    fn default() -> Self {
        Self {
            tracker_kind: IssueTrackerKind::None,
            base_url: String::new(),
            project_key: String::new(),
            api_token_env: "NEON_TRACKER_TOKEN".to_string(),
            email_env: "NEON_TRACKER_EMAIL".to_string(),
        }
    }
}

/// Per-CLI binary and default execution flags.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AgentProfileConfig {
    pub binary: String,
    pub default_model: String,
    pub default_effort: EffortLevel,
    pub default_mode: AgentMode,
}

impl Default for AgentProfileConfig {
    fn default() -> Self {
        Self::default_for(AgentType::Agy)
    }
}

impl AgentProfileConfig {
    /// Constructs a default profile for the given `AgentType`.
    ///
    /// # Args
    /// * `agent_type` - Agent type for which to generate defaults.
    ///
    /// # Returns
    /// Default `AgentProfileConfig`.
    pub fn default_for(agent_type: AgentType) -> Self {
        match agent_type {
            AgentType::Agy => Self {
                binary: "agy".to_string(),
                default_model: "Gemini 4 Neon".to_string(),
                default_effort: EffortLevel::Medium,
                default_mode: AgentMode::Auto,
            },
            AgentType::Claude => Self {
                binary: "claude".to_string(),
                default_model: "Claude Sonnet 4".to_string(),
                default_effort: EffortLevel::Medium,
                default_mode: AgentMode::Auto,
            },
            AgentType::Qwen => Self {
                binary: "qwen".to_string(),
                default_model: "Qwen3-Coder".to_string(),
                default_effort: EffortLevel::Medium,
                default_mode: AgentMode::Auto,
            },
            AgentType::Zsh => Self {
                binary: "/bin/zsh".to_string(),
                default_model: String::new(),
                default_effort: EffortLevel::Medium,
                default_mode: AgentMode::Auto,
            },
        }
    }
}
