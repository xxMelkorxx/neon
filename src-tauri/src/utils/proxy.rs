use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

const SOCKS5_SCHEME: &str = "socks5://";
const SOCKS5H_SCHEME: &str = "socks5h://";

/// Extracts the first `socks5://...` URL from process command-line text and converts it to `socks5h://...`.
///
/// # Args
/// * `text` - Raw command-line string or process listing output.
///
/// # Returns
/// `Some(String)` with the `socks5h://` proxy URL when found, otherwise `None`.
pub fn extract_socks5h_proxy(text: &str) -> Option<String> {
    let start = text.find(SOCKS5_SCHEME)?;
    let rest = &text[start..];
    let end = rest
        .find(|c: char| c.is_whitespace() || c == '"' || c == '\'')
        .unwrap_or(rest.len());
    let candidate = &rest[..end];
    if candidate.len() <= SOCKS5_SCHEME.len() {
        return None;
    }
    Some(format!(
        "{SOCKS5H_SCHEME}{}",
        &candidate[SOCKS5_SCHEME.len()..]
    ))
}

/// Detects the currently active local `socks5://` proxy across running processes and returns it as `socks5h://`.
///
/// # Returns
/// `Some(String)` with the active `socks5h://` URL, or `None` if no local SOCKS5 proxy process is running.
pub fn detect_running_socks5h_proxy() -> Option<String> {
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::new().with_cmd(UpdateKind::OnlyIfNotSet),
    );
    for process in sys.processes().values() {
        for arg in process.cmd() {
            let text = arg.to_string_lossy();
            if let Some(proxy) = extract_socks5h_proxy(&text) {
                return Some(proxy);
            }
        }
    }
    None
}
