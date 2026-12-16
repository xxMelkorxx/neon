use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};

use crate::domain::errors::DomainError;
use crate::domain::models::CommandSpec;
use crate::domain::ports::pty::{PtyExitCallback, PtyOutputCallback, PtyProvider};
#[cfg(windows)]
use crate::utils::process::resolve_binary_in_path;
use crate::utils::utf8::drain_valid_utf8;

const READ_BUFFER_SIZE: usize = 4096;

struct ActivePty {
    generation: u64,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    pid: Option<u32>,
}

/// `portable-pty` implementation of the `PtyProvider` domain port.
#[derive(Default, Clone)]
pub struct PortablePtyProvider {
    sessions: Arc<Mutex<HashMap<String, ActivePty>>>,
    next_generation: Arc<AtomicU64>,
}

impl PortablePtyProvider {
    /// Creates an empty `PortablePtyProvider`.
    ///
    /// # Returns
    /// Initialized PTY provider.
    pub fn new() -> Self {
        Self::default()
    }
}

impl PtyProvider for PortablePtyProvider {
    fn spawn(
        &self,
        session_id: &str,
        spec: &CommandSpec,
        cols: u16,
        rows: u16,
        on_output: PtyOutputCallback,
        on_exit: PtyExitCallback,
    ) -> Result<Option<u32>, DomainError> {
        let _ = self.kill(session_id);

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|err| DomainError::Pty(format!("Failed to open PTY: {err}")))?;

        #[cfg(windows)]
        let mut cmd = {
            let resolved = resolve_binary_in_path(&spec.program);
            let is_batch = resolved
                .as_ref()
                .and_then(|p| p.extension())
                .and_then(|e| e.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat"))
                .unwrap_or(false);
            if is_batch {
                let mut c = CommandBuilder::new("cmd.exe");
                c.arg("/C");
                c.arg(resolved.unwrap().to_string_lossy().into_owned());
                for arg in &spec.args {
                    c.arg(arg);
                }
                c
            } else {
                let program = resolved
                    .map(|p| p.to_string_lossy().into_owned())
                    .unwrap_or_else(|| spec.program.clone());
                let mut c = CommandBuilder::new(program);
                for arg in &spec.args {
                    c.arg(arg);
                }
                c
            }
        };

        #[cfg(not(windows))]
        let mut cmd = {
            let mut c = CommandBuilder::new(&spec.program);
            for arg in &spec.args {
                c.arg(arg);
            }
            c
        };
        cmd.cwd(&spec.cwd);
        if let Ok(path_env) = std::env::var("PATH") {
            cmd.env("PATH", path_env);
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("LANG", "en_US.UTF-8");
        for (key, value) in &spec.env {
            cmd.env(key, value);
        }

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|err| DomainError::Pty(format!("Failed to spawn {}: {err}", spec.program)))?;
        let pid = child.process_id();

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|err| DomainError::Pty(format!("Failed to clone PTY reader: {err}")))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|err| DomainError::Pty(format!("Failed to take PTY writer: {err}")))?;

        let generation = self.next_generation.fetch_add(1, Ordering::Relaxed) + 1;
        {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| DomainError::Pty("PTY registry lock poisoned".to_string()))?;
            guard.insert(
                session_id.to_string(),
                ActivePty {
                    generation,
                    master: pair.master,
                    writer,
                    child,
                    pid,
                },
            );
        }

        let sid = session_id.to_string();
        let sessions_ref = Arc::clone(&self.sessions);
        thread::spawn(move || {
            let mut buf = [0u8; READ_BUFFER_SIZE];
            let mut pending: Vec<u8> = Vec::with_capacity(READ_BUFFER_SIZE);
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        pending.extend_from_slice(&buf[..n]);
                        let chunk = drain_valid_utf8(&mut pending);
                        if !chunk.is_empty() {
                            on_output(sid.clone(), chunk);
                        }
                    }
                    Err(_) => break,
                }
            }
            if !pending.is_empty() {
                on_output(sid.clone(), String::from_utf8_lossy(&pending).into_owned());
            }

            let removed = sessions_ref.lock().ok().and_then(|mut map| {
                let is_same = map.get(&sid).map(|a| a.generation) == Some(generation);
                if is_same {
                    map.remove(&sid)
                } else {
                    None
                }
            });
            if let Some(mut active) = removed {
                let exit_code = active.child.wait().ok().map(|status| status.exit_code());
                on_exit(sid, exit_code);
            }
        });

        Ok(pid)
    }

    fn write(&self, session_id: &str, data: &str) -> Result<(), DomainError> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| DomainError::Pty("PTY registry lock poisoned".to_string()))?;
        let active = guard
            .get_mut(session_id)
            .ok_or_else(|| DomainError::NotFound(format!("Active PTY {session_id}")))?;
        active
            .writer
            .write_all(data.as_bytes())
            .map_err(|err| DomainError::Pty(format!("Failed to write to PTY: {err}")))?;
        active
            .writer
            .flush()
            .map_err(|err| DomainError::Pty(format!("Failed to flush PTY: {err}")))?;
        Ok(())
    }

    fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), DomainError> {
        let guard = self
            .sessions
            .lock()
            .map_err(|_| DomainError::Pty("PTY registry lock poisoned".to_string()))?;
        let active = guard
            .get(session_id)
            .ok_or_else(|| DomainError::NotFound(format!("Active PTY {session_id}")))?;
        active
            .master
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|err| DomainError::Pty(format!("Failed to resize PTY: {err}")))?;
        Ok(())
    }

    fn kill(&self, session_id: &str) -> Result<(), DomainError> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| DomainError::Pty("PTY registry lock poisoned".to_string()))?;
        if let Some(mut active) = guard.remove(session_id) {
            let _ = active.child.kill();
            let _ = active.child.wait();
        }
        Ok(())
    }

    fn get_pid(&self, session_id: &str) -> Option<u32> {
        self.sessions
            .lock()
            .ok()
            .and_then(|guard| guard.get(session_id).and_then(|p| p.pid))
    }
}
