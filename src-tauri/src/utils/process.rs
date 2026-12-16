use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
const DEFAULT_PATHEXT: &str = ".EXE;.CMD;.BAT;.COM;.PS1";

/// Resolves a CLI binary name to its executable path by searching `PATH` (and `PATHEXT` on Windows).
///
/// # Args
/// * `binary` - Executable name or explicit filesystem path.
///
/// # Returns
/// `Some(PathBuf)` when a matching file is found, otherwise `None`.
pub fn resolve_binary_in_path(binary: &str) -> Option<PathBuf> {
    let trimmed = binary.trim();
    if trimmed.is_empty() {
        return None;
    }

    let direct = Path::new(trimmed);
    if direct.components().count() > 1 {
        return direct.is_file().then(|| direct.to_path_buf());
    }

    let paths = std::env::var_os("PATH")?;

    #[cfg(windows)]
    let extensions: Vec<String> = {
        let raw = std::env::var("PATHEXT").unwrap_or_else(|_| DEFAULT_PATHEXT.to_string());
        raw.split(';')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect()
    };

    for dir in std::env::split_paths(&paths) {
        let exact = dir.join(trimmed);
        if exact.is_file() {
            return Some(exact);
        }

        #[cfg(windows)]
        if direct.extension().is_none() {
            for ext in &extensions {
                let candidate = dir.join(format!("{trimmed}{ext}"));
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

/// Checks whether a CLI binary is discoverable on the current `PATH`.
///
/// # Args
/// * `binary` - Executable name or path.
///
/// # Returns
/// `true` if the binary exists on disk or in `PATH`.
pub fn is_binary_in_path(binary: &str) -> bool {
    resolve_binary_in_path(binary).is_some()
}

/// Builds a `std::process::Command` configured for silent background execution.
///
/// On Windows, sets `CREATE_NO_WINDOW` to prevent flashing console windows and resolves
/// `.cmd`/`.bat` shims via `cmd /C`.
///
/// # Args
/// * `program` - Executable name or path.
///
/// # Returns
/// Configured `Command` ready for arguments and execution.
pub fn new_background_command(program: &str) -> Command {
    #[cfg(windows)]
    {
        let resolved = resolve_binary_in_path(program);
        let mut cmd = match resolved.as_ref().and_then(|p| p.extension()).and_then(|e| e.to_str()) {
            Some(ext) if ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat") => {
                let mut c = Command::new("cmd");
                c.args(["/C", &resolved.unwrap().to_string_lossy()]);
                c
            }
            _ => Command::new(resolved.as_deref().unwrap_or_else(|| Path::new(program))),
        };
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }

    #[cfg(not(windows))]
    {
        Command::new(program)
    }
}

/// Returns the default interactive shell binary for the current operating system.
///
/// # Returns
/// `pwsh.exe` or `powershell.exe` on Windows, or `/bin/zsh` on Unix.
pub fn default_shell_binary() -> String {
    #[cfg(windows)]
    {
        if is_binary_in_path("pwsh.exe") {
            "pwsh.exe".to_string()
        } else {
            "powershell.exe".to_string()
        }
    }

    #[cfg(not(windows))]
    {
        "/bin/zsh".to_string()
    }
}
