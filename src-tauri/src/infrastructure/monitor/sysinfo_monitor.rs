use std::collections::HashSet;
use std::fs::{OpenOptions, TryLockError};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use sysinfo::{Pid, ProcessesToUpdate, System};

use crate::domain::ports::monitor::ResourceMonitor;
use crate::utils::path::is_safe_path_segment;

const BYTES_PER_MB: u64 = 1024 * 1024;
const AGY_PRESENCE_REL: &str = ".gemini/antigravity-cli/presence";
const PROCESS_REFRESH_TTL: Duration = Duration::from_secs(2);

struct MonitorState {
    system: System,
    last_refresh: Option<Instant>,
}

impl MonitorState {
    fn ensure_fresh(&mut self) {
        let stale = self
            .last_refresh
            .map(|t| t.elapsed() >= PROCESS_REFRESH_TTL)
            .unwrap_or(true);
        if stale {
            self.system.refresh_processes(ProcessesToUpdate::All, true);
            self.last_refresh = Some(Instant::now());
        }
    }
}

/// `sysinfo` and POSIX file-lock implementation of `ResourceMonitor`.
pub struct SysinfoMonitor {
    state: Mutex<MonitorState>,
}

impl Default for SysinfoMonitor {
    fn default() -> Self {
        Self::new()
    }
}

impl SysinfoMonitor {
    /// Creates a new `SysinfoMonitor`.
    ///
    /// # Returns
    /// Initialized monitor instance.
    pub fn new() -> Self {
        Self {
            state: Mutex::new(MonitorState {
                system: System::new(),
                last_refresh: None,
            }),
        }
    }
}

impl ResourceMonitor for SysinfoMonitor {
    fn process_tree_memory_mb(&self, pid: u32) -> u64 {
        let Ok(mut guard) = self.state.lock() else {
            return 0;
        };
        guard.ensure_fresh();

        let tree = collect_subtree(&guard.system, Pid::from_u32(pid));
        let total_bytes: u64 = tree
            .iter()
            .filter_map(|p| guard.system.process(*p))
            .map(|p| p.memory())
            .sum();

        total_bytes / BYTES_PER_MB
    }

    fn is_uuid_open_externally(&self, uuid: &str, ignore_pid: Option<u32>) -> bool {
        if uuid.trim().is_empty() {
            return false;
        }

        // If Neon does not own a PTY for this session, check agy's POSIX presence lock file.
        if ignore_pid.is_none() && is_agy_presence_locked(uuid) {
            return true;
        }

        let Ok(mut guard) = self.state.lock() else {
            return false;
        };
        guard.ensure_fresh();

        let ignored_tree = ignore_pid
            .map(|p| collect_subtree(&guard.system, Pid::from_u32(p)))
            .unwrap_or_default();

        for (pid, proc_info) in guard.system.processes() {
            if ignored_tree.contains(pid) {
                continue;
            }
            if proc_info
                .cmd()
                .iter()
                .any(|arg| arg.to_string_lossy().contains(uuid))
            {
                return true;
            }
        }

        false
    }
}

fn is_agy_presence_locked(uuid: &str) -> bool {
    if !is_safe_path_segment(uuid) {
        return false;
    }
    let Some(home) = dirs::home_dir() else {
        return false;
    };
    let lock_path = home.join(AGY_PRESENCE_REL).join(format!("{uuid}.lock"));
    if !lock_path.is_file() {
        return false;
    }

    let Ok(file) = OpenOptions::new().read(true).write(true).open(&lock_path) else {
        return false;
    };

    match file.try_lock() {
        Ok(()) => false,
        Err(TryLockError::WouldBlock) => true,
        Err(_) => false,
    }
}

fn collect_subtree(sys: &System, root: Pid) -> HashSet<Pid> {
    let mut tree = HashSet::new();
    tree.insert(root);

    let mut grew = true;
    while grew {
        grew = false;
        for (proc_pid, proc_info) in sys.processes() {
            if let Some(parent) = proc_info.parent() {
                if tree.contains(&parent) && tree.insert(*proc_pid) {
                    grew = true;
                }
            }
        }
    }
    tree
}
