/// Drains the longest valid UTF-8 prefix from a streaming byte buffer,
/// preserving any trailing incomplete multi-byte UTF-8 sequence (1-3 bytes) for the next read.
///
/// # Args
/// * `pending` - Mutable byte buffer accumulating raw PTY chunks.
///
/// # Returns
/// Valid UTF-8 string ready to emit to the terminal frontend.
pub fn drain_valid_utf8(pending: &mut Vec<u8>) -> String {
    let mut output = String::new();

    while !pending.is_empty() {
        match std::str::from_utf8(pending) {
            Ok(valid) => {
                output.push_str(valid);
                pending.clear();
                break;
            }
            Err(err) => {
                let valid_len = err.valid_up_to();
                if valid_len > 0 {
                    if let Ok(valid) = std::str::from_utf8(&pending[..valid_len]) {
                        output.push_str(valid);
                    }
                    pending.drain(..valid_len);
                }
                match err.error_len() {
                    // Incomplete multi-byte sequence at the tail: wait for more bytes.
                    None => break,
                    // Genuine invalid byte sequence: emit replacement and skip it.
                    Some(invalid_len) => {
                        output.push('\u{FFFD}');
                        pending.drain(..invalid_len);
                    }
                }
            }
        }
    }

    output
}
