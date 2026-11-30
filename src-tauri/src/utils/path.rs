use std::fs;
use std::path::{Path, PathBuf};

use crate::domain::errors::DomainError;

/// Resolves a relative path safely within a root directory, preventing path traversal.
///
/// # Args
/// * `root` - Trusted root directory path.
/// * `relative` - Candidate relative path inside `root`.
///
/// # Returns
/// Canonicalized `PathBuf` guaranteed to reside within `root`.
///
/// # Errors
/// Returns `DomainError::Validation` if the target escapes `root` or `DomainError::Filesystem` on I/O failure.
pub fn resolve_within_root(root: &Path, relative: &Path) -> Result<PathBuf, DomainError> {
    let canonical_root = fs::canonicalize(root)
        .map_err(|err| DomainError::Filesystem(format!("Failed to resolve root path: {err}")))?;
    let candidate = canonical_root.join(relative);
    let canonical_target = fs::canonicalize(&candidate)
        .map_err(|err| DomainError::Filesystem(format!("Failed to resolve target path: {err}")))?;

    if !canonical_target.starts_with(&canonical_root) {
        return Err(DomainError::Validation(
            "Target path escapes allowed root directory".to_string(),
        ));
    }

    Ok(canonical_target)
}

/// Checks whether a candidate identifier is a single safe path segment (no separators or `..`).
///
/// # Args
/// * `segment` - Candidate identifier such as a session ID or external UUID.
///
/// # Returns
/// `true` when the segment cannot traverse directories.
pub fn is_safe_path_segment(segment: &str) -> bool {
    !segment.is_empty()
        && segment != "."
        && segment != ".."
        && !segment.contains('/')
        && !segment.contains('\\')
        && !segment.contains('\0')
}

/// Encodes an absolute project path into the hyphen-delimited folder name used by Claude/Qwen CLIs.
///
/// # Args
/// * `path` - Absolute project directory path.
///
/// # Returns
/// Encoded directory name string.
pub fn encode_hyphen_project_path(path: &str) -> String {
    path.chars()
        .map(|ch| match ch {
            '/' | '\\' | '.' | '_' | ' ' => '-',
            other => other,
        })
        .collect()
}

/// Computes total byte size of a directory recursively without following symlinks.
///
/// # Args
/// * `dir` - Directory path to measure.
///
/// # Returns
/// Total size in bytes, or `0` if the directory does not exist.
pub fn directory_size_bytes(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };

    entries
        .filter_map(Result::ok)
        .map(|entry| {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                return 0;
            };
            if meta.file_type().is_symlink() {
                0
            } else if meta.is_dir() {
                directory_size_bytes(&path)
            } else {
                meta.len()
            }
        })
        .sum()
}

/// Expands a leading `~/` prefix to the current user's home directory.
///
/// # Args
/// * `raw` - Raw path string that may start with `~` or `~/`.
///
/// # Returns
/// Expanded `PathBuf`.
pub fn expand_tilde(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from(trimmed));
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

/// Truncates a UTF-8 string to fit within `max_bytes` from the tail (keeping newest lines).
///
/// # Args
/// * `text` - Source text buffer.
/// * `max_bytes` - Maximum allowed byte length.
///
/// # Returns
/// Owned `String` containing the trailing portion within `max_bytes`.
pub fn truncate_tail_utf8(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_string();
    }
    let mut start = text.len() - max_bytes;
    while !text.is_char_boundary(start) && start < text.len() {
        start += 1;
    }
    text[start..].to_string()
}
