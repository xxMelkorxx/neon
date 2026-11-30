use std::path::Path;

use crate::domain::errors::DomainError;
use crate::domain::models::FileEntry;

/// Abstract filesystem port for browsing, reading, editing, and deleting files within a trusted root.
pub trait FileSystemProvider: Send + Sync {
    /// Lists direct children of `relative_dir` inside `root`.
    ///
    /// # Args
    /// * `root` - Trusted root directory (project root or session storage root).
    /// * `relative_dir` - Relative subdirectory path (empty for root).
    /// * `filter_ignored` - When true, skips common build/dependency directories (e.g. `node_modules`, `target`).
    ///
    /// # Returns
    /// Sorted list of `FileEntry` items (directories first, then files).
    ///
    /// # Errors
    /// Returns `DomainError::Validation` on path traversal or `DomainError::Filesystem` on I/O failure.
    fn list_directory(
        &self,
        root: &Path,
        relative_dir: &Path,
        filter_ignored: bool,
    ) -> Result<Vec<FileEntry>, DomainError>;

    /// Reads a UTF-8 text file safely within `root`, capped at `max_bytes`.
    ///
    /// # Args
    /// * `root` - Trusted root directory.
    /// * `relative_path` - Relative file path inside `root`.
    /// * `max_bytes` - Maximum bytes to read to protect UI memory.
    ///
    /// # Returns
    /// UTF-8 file content (lossy for non-UTF-8 bytes).
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn read_file(
        &self,
        root: &Path,
        relative_path: &Path,
        max_bytes: usize,
    ) -> Result<String, DomainError>;

    /// Writes UTF-8 content to an existing or new file strictly within `root`.
    ///
    /// # Args
    /// * `root` - Trusted root directory.
    /// * `relative_path` - Relative file path inside `root`.
    /// * `content` - New file content.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn write_file(
        &self,
        root: &Path,
        relative_path: &Path,
        content: &str,
    ) -> Result<(), DomainError>;

    /// Deletes a file or directory strictly within `root`.
    ///
    /// # Args
    /// * `root` - Trusted root directory.
    /// * `relative_path` - Relative path inside `root`.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn delete_entry(&self, root: &Path, relative_path: &Path) -> Result<(), DomainError>;

    /// Renames a file or directory in-place within its parent directory inside `root`.
    ///
    /// # Args
    /// * `root` - Trusted root directory.
    /// * `relative_path` - Existing relative path inside `root`.
    /// * `new_name` - New single-segment entry name (no path separators).
    ///
    /// # Returns
    /// New relative path (POSIX-style) inside `root`.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` on invalid name/collision or `DomainError::Filesystem` on I/O failure.
    fn rename_entry(
        &self,
        root: &Path,
        relative_path: &Path,
        new_name: &str,
    ) -> Result<String, DomainError>;

    /// Reveals a file or directory in the host OS file manager (Finder / Explorer / xdg-open).
    ///
    /// # Args
    /// * `root` - Trusted root directory.
    /// * `relative_path` - Relative path inside `root`.
    ///
    /// # Returns
    /// Unit on success.
    ///
    /// # Errors
    /// Returns `DomainError::Validation` or `DomainError::Filesystem`.
    fn reveal_in_file_manager(&self, root: &Path, relative_path: &Path) -> Result<(), DomainError>;
}
