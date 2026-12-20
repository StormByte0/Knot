//! Passage boundary splitting for SugarCube.
//!
//! Delegates to the unified single-pass [`crate::header::split_passages`]
//! scanner so all format plugins share identical Twee 3 header boundary and
//! CRLF/LF offset handling without external lexer dependencies.

use crate::header::{self, TweeHeader};

/// Parse passage headers and body slices from the full source text.
///
/// Returns a list of `(TweeHeader, body_text)` pairs. The body text is the
/// raw text between the end of this header line and the start of the next
/// header (or end of file).
#[inline]
pub(crate) fn split_passages(text: &str) -> Vec<(TweeHeader, &str)> {
    header::split_passages(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_passages_carries_line_indices_and_metadata() {
        // LF file:
        //   line 0: :: A {"position":"1,2"}
        //   line 1: body
        //   line 2: :: B
        //   line 3: more
        //   line 4: :: C           (last line, no trailing newline)
        let text = ":: A {\"position\":\"1,2\"}\nbody\n:: B\nmore\n:: C";
        let parts = split_passages(text);

        let lines: Vec<u32> = parts.iter().map(|(h, _)| h.line).collect();
        assert_eq!(lines, vec![0, 2, 4]);
        assert_eq!(parts[0].0.name, "A");
        assert_eq!(
            parts[0].0.metadata_json.as_deref(),
            Some(r#"{"position":"1,2"}"#)
        );
        assert_eq!(parts[1].0.name, "B");
        assert_eq!(parts[2].0.name, "C");
    }

    #[test]
    fn split_passages_line_indices_crlf() {
        // CRLF file: every header line still gets its 0-based index.
        let text = ":: A\r\nbody\r\n:: B\r\nmore\r\n";
        let parts = split_passages(text);
        let lines: Vec<u32> = parts.iter().map(|(h, _)| h.line).collect();
        assert_eq!(lines, vec![0, 2]);
    }

    #[test]
    fn split_passages_body_slices_unchanged() {
        // The line-index addition must not perturb body slicing.
        let text = ":: A\nhello\n:: B\nworld\n";
        let parts = split_passages(text);
        assert_eq!(parts[0].1, "hello\n");
        assert_eq!(parts[1].1, "world\n");
    }
}
