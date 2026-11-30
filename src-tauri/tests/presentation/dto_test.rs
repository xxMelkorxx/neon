use agywarp_lib::domain::enums::SessionTagColor;
use agywarp_lib::presentation::dto::UpdateSessionMetaRequest;

#[test]
fn nullable_tag_color_distinguishes_explicit_null_from_omitted() {
    let cleared: UpdateSessionMetaRequest =
        serde_json::from_str(r#"{"session_id":"s1","tag_color":null}"#).unwrap();
    assert_eq!(cleared.tag_color, Some(None));

    let omitted: UpdateSessionMetaRequest =
        serde_json::from_str(r#"{"session_id":"s1"}"#).unwrap();
    assert_eq!(omitted.tag_color, None);

    let set_green: UpdateSessionMetaRequest =
        serde_json::from_str(r#"{"session_id":"s1","tag_color":"green"}"#).unwrap();
    assert_eq!(set_green.tag_color, Some(Some(SessionTagColor::Green)));
}
