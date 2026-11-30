use std::fs;
use std::path::Path;

use agywarp_lib::utils::path::{resolve_within_root, truncate_tail_utf8};

#[test]
fn rejects_path_traversal_outside_root() {
    let base = std::env::temp_dir().join("agywarp_path_test");
    let nested = base.join("inside");
    let _ = fs::create_dir_all(&nested);
    let inside_file = nested.join("ok.txt");
    let outside_file = base.join("outside.txt");
    fs::write(&inside_file, "ok").unwrap();
    fs::write(&outside_file, "secret").unwrap();

    assert!(resolve_within_root(&nested, Path::new("ok.txt")).is_ok());
    assert!(resolve_within_root(&nested, Path::new("../outside.txt")).is_err());

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn truncates_tail_safely_on_utf8_boundaries() {
    let input = "hello-мир-world";
    let truncated = truncate_tail_utf8(input, 7);
    assert!(truncated.len() <= 7);
    assert!(truncated.ends_with("world"));
}
