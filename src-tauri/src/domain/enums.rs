use std::str::FromStr;

use serde::{Deserialize, Serialize};

use crate::domain::errors::DomainError;

/// Working-tree Git status of a project file or directory.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitFileStatus {
    Modified,
    Added,
    Untracked,
    Ignored,
    Conflicted,
}

/// Scope of an agent rule, memory file, or skill.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuleScope {
    Project,
    Global,
}

/// Supported external issue tracker backends configured in `config.yaml`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum IssueTrackerKind {
    #[default]
    None,
    Jira,
    Linear,
}

/// Supported CLI agent runtimes managed by AgyWarp.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentType {
    Agy,
    Claude,
    Qwen,
    Zsh,
}

impl AgentType {
    /// Returns the canonical string identifier for this agent type.
    ///
    /// # Returns
    /// A static lowercase string slice representing the agent type.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Agy => "agy",
            Self::Claude => "claude",
            Self::Qwen => "qwen",
            Self::Zsh => "zsh",
        }
    }
}

impl FromStr for AgentType {
    type Err = DomainError;

    /// Parses an `AgentType` from its canonical string name.
    ///
    /// # Args
    /// * `value` - String identifier such as `"agy"` or `"zsh"`.
    ///
    /// # Returns
    /// Parsed `AgentType`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` if the identifier is unknown.
    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "agy" => Ok(Self::Agy),
            "claude" => Ok(Self::Claude),
            "qwen" => Ok(Self::Qwen),
            "zsh" => Ok(Self::Zsh),
            other => Err(DomainError::Validation(format!("Unknown agent type: {other}"))),
        }
    }
}

/// Lifecycle state of a terminal session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionStatus {
    Active,
    Sleeping,
}

impl SessionStatus {
    /// Returns the canonical string representation of this status.
    ///
    /// # Returns
    /// `"active"` or `"sleeping"`.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Sleeping => "sleeping",
        }
    }
}

impl FromStr for SessionStatus {
    type Err = DomainError;

    /// Parses a `SessionStatus` from string.
    ///
    /// # Args
    /// * `value` - Status string (`"active"` or `"sleeping"`).
    ///
    /// # Returns
    /// Parsed `SessionStatus`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` for unrecognized values.
    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "active" => Ok(Self::Active),
            "sleeping" => Ok(Self::Sleeping),
            other => Err(DomainError::Validation(format!(
                "Unknown session status: {other}"
            ))),
        }
    }
}

/// Manual color strip tag applied to a session card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionTagColor {
    Green,
    Red,
    Amber,
    Cyan,
    Purple,
}

impl SessionTagColor {
    /// Returns the canonical string identifier for this tag color.
    ///
    /// # Returns
    /// Lowercase color name.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Green => "green",
            Self::Red => "red",
            Self::Amber => "amber",
            Self::Cyan => "cyan",
            Self::Purple => "purple",
        }
    }
}

impl FromStr for SessionTagColor {
    type Err = DomainError;

    /// Parses a `SessionTagColor` from string.
    ///
    /// # Args
    /// * `value` - Color name string.
    ///
    /// # Returns
    /// Parsed `SessionTagColor`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` if the color is not supported.
    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "green" => Ok(Self::Green),
            "red" => Ok(Self::Red),
            "amber" => Ok(Self::Amber),
            "cyan" => Ok(Self::Cyan),
            "purple" => Ok(Self::Purple),
            other => Err(DomainError::Validation(format!("Unknown tag color: {other}"))),
        }
    }
}

/// Supported neon color themes for the desktop interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThemeId {
    #[default]
    NeonTeal,
    CyberViolet,
    EmeraldMatrix,
    ArcticIce,
    AmberCarbon,
}

/// Reasoning effort level passed to supported AI CLI agents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum EffortLevel {
    Low,
    #[default]
    Medium,
    High,
    Xhigh,
    Max,
}

impl EffortLevel {
    /// Returns the CLI flag value for this effort level.
    ///
    /// # Returns
    /// Lowercase effort string.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Xhigh => "xhigh",
            Self::Max => "max",
        }
    }
}

/// Execution mode passed to supported AI CLI agents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum AgentMode {
    #[default]
    Auto,
    Plan,
    AcceptEdits,
}

impl AgentMode {
    /// Returns the CLI flag value for this execution mode.
    ///
    /// # Returns
    /// Kebab-case mode string.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Plan => "plan",
            Self::AcceptEdits => "accept-edits",
        }
    }
}
