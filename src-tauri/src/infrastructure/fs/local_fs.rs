use std::fs::{self, File};
use std::io::Read;
use std::path::Path;
use std::process::Command;

use crate::domain::errors::DomainError;
use crate::domain::models::FileEntry;
use crate::domain::ports::filesystem::FileSystemProvider;
use crate::utils::path::resolve_within_root;

const IGNORED_PROJECT_DIRS: &[&str] = &[".git"];

/// Local filesystem implementation of `FileSystemProvider` enforcing root containment.
#[derive(Clone, Default)]
pub struct LocalFileSystemProvider;

impl LocalFileSystemProvider {
    /// Creates a new `LocalFileSystemProvider`.
    ///
    /// # Returns
    /// Initialized provider.
    pub fn new() -> Self {
        Self
    }
}

impl FileSystemProvider for LocalFileSystemProvider {
    fn list_directory(
        &self,
        root: &Path,
        relative_dir: &Path,
        filter_ignored: bool,
    ) -> Result<Vec<FileEntry>, DomainError> {
        let target_dir = if relative_dir.as_os_str().is_empty() {
            fs::canonicalize(root).map_err(|err| {
                DomainError::Filesystem(format!("Failed to resolve root directory: {err}"))
            })?
        } else {
            resolve_within_root(root, relative_dir)?
        };

        let canonical_root = fs::canonicalize(root).map_err(|err| {
            DomainError::Filesystem(format!("Failed to resolve root directory: {err}"))
        })?;

        let read_dir = fs::read_dir(&target_dir).map_err(|err| {
            DomainError::Filesystem(format!("Failed to list directory: {err}"))
        })?;

        let mut entries = Vec::new();
        for item in read_dir.filter_map(Result::ok) {
            let path = item.path();
            let name = item.file_name().to_string_lossy().into_owned();
            let is_dir = path.is_dir();

            if filter_ignored && is_dir && IGNORED_PROJECT_DIRS.contains(&name.as_str()) {
                continue;
            }

            let rel = path
                .strip_prefix(&canonical_root)
                .unwrap_or(&path)
                .to_string_lossy()
                .into_owned();
            let size_bytes = if is_dir {
                0
            } else {
                item.metadata().map(|m| m.len()).unwrap_or(0)
            };

            entries.push(FileEntry {
                name,
                relative_path: rel,
                is_dir,
                size_bytes,
            });
        }

        entries.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(entries)
    }

    fn read_file(
        &self,
        root: &Path,
        relative_path: &Path,
        max_bytes: usize,
    ) -> Result<String, DomainError> {
        let target = resolve_within_root(root, relative_path)?;
        let file = File::open(&target)
            .map_err(|err| DomainError::Filesystem(format!("Failed to open file: {err}")))?;
        let mut buf = Vec::new();
        file.take(max_bytes as u64)
            .read_to_end(&mut buf)
            .map_err(|err| DomainError::Filesystem(format!("Failed to read file: {err}")))?;
        Ok(String::from_utf8_lossy(&buf).into_owned())
    }

    fn write_file(
        &self,
        root: &Path,
        relative_path: &Path,
        content: &str,
    ) -> Result<(), DomainError> {
        let target = resolve_within_root(root, relative_path)?;
        fs::write(&target, content)
            .map_err(|err| DomainError::Filesystem(format!("Failed to write file: {err}")))
    }

    fn delete_entry(&self, root: &Path, relative_path: &Path) -> Result<(), DomainError> {
        let target = resolve_within_root(root, relative_path)?;
        let canonical_root = fs::canonicalize(root).map_err(|err| {
            DomainError::Filesystem(format!("Failed to resolve root directory: {err}"))
        })?;
        if target == canonical_root {
            return Err(DomainError::Validation(
                "Cannot delete root directory".to_string(),
            ));
        }

        if target.is_dir() {
            fs::remove_dir_all(&target)
                .map_err(|err| DomainError::Filesystem(format!("Failed to delete dir: {err}")))
        } else {
            fs::remove_file(&target)
                .map_err(|err| DomainError::Filesystem(format!("Failed to delete file: {err}")))
        }
    }

    fn rename_entry(
        &self,
        root: &Path,
        relative_path: &Path,
        new_name: &str,
    ) -> Result<String, DomainError> {
        let trimmed = new_name.trim();
        if trimmed.is_empty()
            || trimmed == "."
            || trimmed == ".."
            || trimmed.contains('/')
            || trimmed.contains('\\')
        {
            return Err(DomainError::Validation(
                "Invalid target name for rename".to_string(),
            ));
        }

        let source = resolve_within_root(root, relative_path)?;
        let canonical_root = fs::canonicalize(root).map_err(|err| {
            DomainError::Filesystem(format!("Failed to resolve root directory: {err}"))
        })?;
        if source == canonical_root {
            return Err(DomainError::Validation(
                "Cannot rename root directory".to_string(),
            ));
        }

        let parent = source.parent().ok_or_else(|| {
            DomainError::Validation("Cannot determine parent directory".to_string())
        })?;
        let destination = parent.join(trimmed);
        if destination == source {
            let rel = source
                .strip_prefix(&canonical_root)
                .unwrap_or(&source)
                .to_string_lossy()
                .replace('\\', "/");
            return Ok(rel);
        }
        if destination.exists() {
            return Err(DomainError::Validation(format!(
                "An entry named '{trimmed}' already exists"
            )));
        }

        fs::rename(&source, &destination)
            .map_err(|err| DomainError::Filesystem(format!("Failed to rename entry: {err}")))?;

        let new_rel = destination
            .strip_prefix(&canonical_root)
            .unwrap_or(&destination)
            .to_string_lossy()
            .replace('\\', "/");
        Ok(new_rel)
    }

    fn reveal_in_file_manager(&self, root: &Path, relative_path: &Path) -> Result<(), DomainError> {
        let target = if relative_path.as_os_str().is_empty() {
            fs::canonicalize(root).map_err(|err| {
                DomainError::Filesystem(format!("Failed to resolve root directory: {err}"))
            })?
        } else {
            resolve_within_root(root, relative_path)?
        };

        #[cfg(target_os = "macos")]
        let status = Command::new("open").arg("-R").arg(&target).status();

        #[cfg(target_os = "windows")]
        let status = {
            let raw = target.to_string_lossy();
            let clean = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
            Command::new("explorer")
                .arg(format!("/select,{clean}"))
                .status()
        };

        #[cfg(all(unix, not(target_os = "macos")))]
        let status = {
            let open_path = if target.is_dir() {
                target.as_path()
            } else {
                target.parent().unwrap_or(target.as_path())
            };
            Command::new("xdg-open").arg(open_path).status()
        };

        let status = status.map_err(|err| {
            DomainError::Filesystem(format!("Failed to launch file manager: {err}"))
        })?;
        // Windows `explorer.exe` frequently returns exit code 1 even on success.
        #[cfg(not(target_os = "windows"))]
        if !status.success() {
            return Err(DomainError::Filesystem(
                "File manager command exited with non-zero status".to_string(),
            ));
        }
        #[cfg(target_os = "windows")]
        let _ = status;
        Ok(())
    }
}
