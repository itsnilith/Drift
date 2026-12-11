//! Display text for a dictated phrase, shared by the local recognizer and cloud providers.
use std::sync::LazyLock;

use aho_corasick::{AhoCorasick, AhoCorasickBuilder};

const TAGS: [&str; 7] = [
    "[blank_audio]",
    "[inaudible]",
    "[silence]",
    "[music]",
    "[applause]",
    "[laughter]",
    "[noise]",
];
static NON_SPEECH: LazyLock<AhoCorasick> = LazyLock::new(|| {
    AhoCorasickBuilder::new()
        .ascii_case_insensitive(true)
        .build(TAGS)
        .expect("fixed voice markers")
});

/// Preserve raw results for API callers; the composer requests a single phrase without non-speech tags.
pub fn transcript_text(raw: String, dictation: bool) -> String {
    if !dictation {
        return raw;
    }
    let stripped = NON_SPEECH.replace_all(&raw, &[" "; TAGS.len()]);
    // Match ECMAScript whitespace, including BOM but excluding NEXT LINE.
    let phrase = stripped
        .split(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let annotation = phrase
        .strip_prefix(['[', '('])
        .and_then(|text| text.strip_suffix([']', ')']));
    if annotation.is_some_and(|text| !text.contains([']', ')'])) {
        String::new()
    } else {
        phrase
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dictation_delivers_speech_but_not_recognizer_annotations() {
        for (raw, text) in [
            ("[BLANK_AUDIO]", ""),
            ("  (upbeat music) ", ""),
            ("[ Silence ]", ""),
            ("Refactor the store\n[BLANK_AUDIO]", "Refactor the store"),
            ("First segment\nsecond segment", "First segment second segment"),
            ("open paren (like this) close", "open paren (like this) close"),
            ("   ", ""),
            ("a[Music]b\u{feff}c\u{a0}d", "a b c d"),
            ("a\u{85}b", "a\u{85}b"),
            ("(one) [two]", "(one) [two]"),
            ("語[Noise]句", "語 句"),
        ] {
            assert_eq!(transcript_text(raw.into(), true), text);
            assert_eq!(transcript_text(raw.into(), false), raw);
        }
    }
}
