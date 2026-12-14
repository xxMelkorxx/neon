use std::process::Command;

const SOCKS5_SCHEME: &str = "socks5://";
const SOCKS5H_SCHEME: &str = "socks5h://";

/// Extracts the first `socks5://...` URL from process listing output and converts it to `socks5h://...`.
///
/// # Args
/// * `ps_output` - Raw stdout produced by `ps aux`.
///
/// # Returns
/// `Some(String)` with the `socks5h://` proxy URL when found, otherwise `None`.
pub fn extract_socks5h_proxy(ps_output: &str) -> Option<String> {
    let start = ps_output.find(SOCKS5_SCHEME)?;
    let rest = &ps_output[start..];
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

/// Detects the currently active local `socks5://` proxy from running processes and returns it as `socks5h://`.
///
/// # Returns
/// `Some(String)` with the active `socks5h://` URL, or `None` if no local SOCKS5 proxy process is running.
pub fn detect_running_socks5h_proxy() -> Option<String> {
    let output = Command::new("ps").arg("aux").output().ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    extract_socks5h_proxy(&stdout)
}
