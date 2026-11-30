use agywarp_lib::utils::utf8::drain_valid_utf8;

#[test]
fn preserves_split_cyrillic_and_box_drawing_utf8_across_chunks() {
    // '─' is 3 bytes: [0xE2, 0x94, 0x80]; 'т' is 2 bytes: [0xD1, 0x82]
    let full = "тема ─── ok".as_bytes();
    let split_at = 1; // splits inside 'т'

    let mut pending = full[..split_at].to_vec();
    let first = drain_valid_utf8(&mut pending);
    assert_eq!(first, "");
    assert_eq!(pending.len(), 1);

    // Split inside '─' as well
    pending.extend_from_slice(&full[split_at..10]);
    let second = drain_valid_utf8(&mut pending);
    assert!(!second.contains('\u{FFFD}'));

    pending.extend_from_slice(&full[10..]);
    let third = drain_valid_utf8(&mut pending);
    assert_eq!(format!("{first}{second}{third}"), "тема ─── ok");
    assert!(pending.is_empty());
}
