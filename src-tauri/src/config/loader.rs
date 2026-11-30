use std::fs;
use std::path::Path;

use crate::config::schema::AppConfig;
use crate::domain::errors::DomainError;

/// Parses and validates an `AppConfig` from a YAML string.
///
/// # Args
/// * `raw_yaml` - Raw YAML configuration text.
///
/// # Returns
/// Validated `AppConfig`.
///
/// # Errors
/// Returns `DomainError::Config` on YAML syntax errors or invalid field values.
pub fn parse_config_str(raw_yaml: &str) -> Result<AppConfig, DomainError> {
    let config: AppConfig = serde_yml::from_str(raw_yaml)
        .map_err(|err| DomainError::Config(format!("Failed to parse config YAML: {err}")))?;
    config.validate()?;
    Ok(config)
}

/// Loads `AppConfig` from disk, falling back to defaults if the file does not exist.
///
/// # Args
/// * `path` - Path to the YAML configuration file.
///
/// # Returns
/// Validated `AppConfig`.
///
/// # Errors
/// Returns `DomainError::Config` if reading or parsing fails.
pub fn load_config_from_path(path: &Path) -> Result<AppConfig, DomainError> {
    if !path.exists() {
        let default_cfg = AppConfig::default();
        default_cfg.validate()?;
        return Ok(default_cfg);
    }

    let raw = fs::read_to_string(path)
        .map_err(|err| DomainError::Config(format!("Failed to read config file: {err}")))?;
    parse_config_str(&raw)
}
