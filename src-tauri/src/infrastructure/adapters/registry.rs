use std::collections::HashMap;
use std::sync::Arc;

use crate::config::schema::AppConfig;
use crate::domain::enums::AgentType;
use crate::domain::errors::DomainError;
use crate::domain::ports::agent::AgentAdapter;
use crate::infrastructure::adapters::agy::AgyAdapter;
use crate::infrastructure::adapters::shell::ShellAdapter;

/// Registry mapping each `AgentType` to its `AgentAdapter` implementation.
#[derive(Clone)]
pub struct AdapterRegistry {
    adapters: HashMap<AgentType, Arc<dyn AgentAdapter>>,
}

impl AdapterRegistry {
    /// Builds the default registry from `AppConfig`.
    ///
    /// # Args
    /// * `config` - Loaded application configuration.
    ///
    /// # Returns
    /// Populated `AdapterRegistry`.
    pub fn from_config(config: &AppConfig) -> Self {
        let mut adapters: HashMap<AgentType, Arc<dyn AgentAdapter>> = HashMap::new();
        adapters.insert(
            AgentType::Agy,
            Arc::new(AgyAdapter::new(config.agent_profile(AgentType::Agy))),
        );
        adapters.insert(
            AgentType::Zsh,
            Arc::new(ShellAdapter::new(config.agent_profile(AgentType::Zsh))),
        );
        Self { adapters }
    }

    /// Creates a registry from an explicit map of adapters (useful for testing).
    ///
    /// # Args
    /// * `adapters` - Map of `AgentType` to `AgentAdapter`.
    ///
    /// # Returns
    /// Populated `AdapterRegistry`.
    pub fn from_map(adapters: HashMap<AgentType, Arc<dyn AgentAdapter>>) -> Self {
        Self { adapters }
    }

    /// Resolves the adapter for a given `AgentType`.
    ///
    /// # Args
    /// * `agent_type` - Requested agent runtime.
    ///
    /// # Returns
    /// Shared reference to the matching `AgentAdapter`.
    ///
    /// # Errors
    /// Returns `DomainError::Adapter` if no adapter is registered for `agent_type`.
    pub fn get(&self, agent_type: AgentType) -> Result<Arc<dyn AgentAdapter>, DomainError> {
        self.adapters
            .get(&agent_type)
            .cloned()
            .ok_or_else(|| DomainError::Adapter(format!("No adapter registered for {agent_type:?}")))
    }
}
