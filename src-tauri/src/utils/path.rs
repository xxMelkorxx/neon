use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
#[cfg(unix)]
use std::process::Command;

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
            '/' | '\\' | ':' | '.' | '_' | ' ' => '-',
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
    if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix(r"~\")) {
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

/// Hydrates the process `PATH` from the user's login shell and standard developer bin directories.
///
/// macOS GUI `.app` bundles launched from Finder/Dock receive only `/usr/bin:/bin:/usr/sbin:/sbin`,
/// so calling this once at startup ensures CLIs (`agy`, `claude`, `qwen`, `git`, `node`) are discoverable.
///
/// # Returns
/// The merged `PATH` string applied to the current process environment.
pub fn hydrate_login_shell_path() -> String {
    let mut ordered: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut push_paths = |raw: &str| {
        for segment in std::env::split_paths(raw) {
            let s = segment.to_string_lossy().into_owned();
            if !s.is_empty() && seen.insert(s.clone()) {
                ordered.push(s);
            }
        }
    };

    #[cfg(unix)]
    {
        let shell = std::env::var("SHELL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "/bin/zsh".to_string());
        if let Ok(output) = Command::new(&shell)
            .args(["-ilc", "printf '%s' \"$PATH\""])
            .output()
        {
            if output.status.success() {
                let shell_path = String::from_utf8_lossy(&output.stdout);
                // Guard against noisy shell profiles printing banners before PATH.
                if let Some(last_line) = shell_path.lines().last() {
                    push_paths(last_line.trim());
                }
            }
        }
    }

    if let Ok(current) = std::env::var("PATH") {
        push_paths(&current);
    }

    if let Some(home) = dirs::home_dir() {
        for rel in [".local/bin", ".cargo/bin", ".gemini/antigravity-cli/bin", "bin"] {
            let candidate = home.join(rel);
            if candidate.is_dir() {
                push_paths(&candidate.to_string_lossy());
            }
        }
    }

    #[cfg(unix)]
    {
        for sys_dir in ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin"] {
            if Path::new(sys_dir).is_dir() {
                push_paths(sys_dir);
            }
        }
    }

    let joined = std::env::join_paths(&ordered)
        .map(|os| os.to_string_lossy().into_owned())
        .unwrap_or_else(|_| ordered.join(":"));
    std::env::set_var("PATH", &joined);
    joined
}
