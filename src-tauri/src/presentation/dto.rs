use serde::{Deserialize, Deserializer, Serialize};

use crate::domain::enums::{AgentMode, AgentType, EffortLevel, SessionTagColor};

/// Deserializes a JSON field into `Option<Option<T>>` where an explicit `null`
/// produces `Some(None)` and an omitted key produces `None`.
fn deserialize_nullable_field<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

/// Payload emitted over Tauri events when PTY output arrives.
#[derive(Debug, Clone, Serialize)]
pub struct PtyOutputEvent {
    pub session_id: String,
    pub data: String,
}

/// Payload emitted over Tauri events when a PTY process exits.
#[derive(Debug, Clone, Serialize)]
pub struct PtyExitEvent {
    pub session_id: String,
    pub exit_code: Option<u32>,
}

/// Request DTO for creating a new workspace project.
#[derive(Debug, Deserialize)]
pub struct AddProjectRequest {
    pub name: String,
    pub path: String,
    pub default_agent: Option<AgentType>,
}

/// Request DTO for creating and spawning a new session.
#[derive(Debug, Deserialize)]
pub struct CreateSessionRequest {
    pub project_id: String,
    pub name: String,
    pub agent_type: AgentType,
    pub cols: u16,
    pub rows: u16,
}

/// Request DTO for updating mutable session metadata.
#[derive(Debug, Deserialize)]
pub struct UpdateSessionMetaRequest {
    pub session_id: String,
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_field")]
    pub tag_color: Option<Option<SessionTagColor>>,
    pub pinned: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_nullable_field")]
    pub external_uuid: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_field")]
    pub model: Option<Option<String>>,
    pub effort: Option<EffortLevel>,
    pub mode: Option<AgentMode>,
}
