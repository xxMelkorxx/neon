/// Abstract system resource and external process monitoring port.
pub trait ResourceMonitor: Send + Sync {
    /// Calculates total resident memory in megabytes for a process and its children.
    ///
    /// # Args
    /// * `pid` - Root OS process identifier.
    ///
    /// # Returns
    /// Total memory usage in megabytes (MB).
    fn process_tree_memory_mb(&self, pid: u32) -> u64;

    /// Checks whether a conversation UUID is currently held open by another CLI instance outside AgyWarp.
    ///
    /// # Args
    /// * `uuid` - External conversation UUID.
    /// * `ignore_pid` - Optional PID owned by AgyWarp itself so our own PTY is not flagged.
    ///
    /// # Returns
    /// `true` if another process currently holds a lock or is running with this UUID.
    fn is_uuid_open_externally(&self, uuid: &str, ignore_pid: Option<u32>) -> bool;
}
