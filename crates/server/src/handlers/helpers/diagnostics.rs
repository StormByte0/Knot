//! Diagnostic publishing, severity mapping, format-delegated variable analysis,
//! related-information construction, and special passage seed supplementation.

use knot_core::graph::DiagnosticKind;
use knot_core::passage::StoryFormat;
use knot_core::{AnalysisEngine, Workspace};
use knot_formats::plugin as fmt_plugin;
use lsp_types::*;
use std::collections::HashMap;
use url::Url;

use super::code_actions::extract_variable_name;
use super::position::{
    byte_offset_to_position, byte_range_to_lsp_range, find_passage_name_range_span_based,
};

// ===========================================================================
// Incoming link counting
// ===========================================================================

/// Count the number of incoming links to a passage from other passages.
/// Deduplicates by passage name to avoid double-counting when the same
/// passage name appears in multiple documents (e.g., during race conditions).
pub(crate) fn count_incoming_links(workspace: &Workspace, passage_name: &str) -> usize {
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for doc in workspace.documents() {
        for passage in &doc.passages {
            if passage.links.iter().any(|l| l.target == passage_name) {
                seen.insert(passage.name.clone());
            }
        }
    }
    // Also count graph edges (handles dynamic navigation links)
    for source in workspace.graph.incoming_neighbors(passage_name) {
        seen.insert(source);
    }
    seen.len()
}

/// Get the list of passage names that link to a given passage.
/// Deduplicates by source passage name.
pub(crate) fn incoming_link_sources(workspace: &Workspace, passage_name: &str) -> Vec<String> {
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for doc in workspace.documents() {
        for passage in &doc.passages {
            if passage.links.iter().any(|l| l.target == passage_name) {
                seen.insert(passage.name.clone());
            }
        }
    }
    for source in workspace.graph.incoming_neighbors(passage_name) {
        seen.insert(source);
    }
    let mut sources: Vec<String> = seen.into_iter().collect();
    sources.sort();
    sources
}

// ===========================================================================
// Diagnostic publishing
// ===========================================================================

/// Publish diagnostics to **all** affected files. This combines:
/// - Graph analysis diagnostics (broken links, unreachable, loops, etc.)
/// - Format plugin diagnostics (syntax errors, parsing warnings, etc.)
///
/// Groups results by `file_uri` and publishes each group separately.
/// Since LSP `publishDiagnostics` replaces all previous diagnostics for a URI,
/// both sources must be published together to avoid one source wiping
/// out another's diagnostics.
/// Build all LSP `Diagnostic` objects for publishing, grouped by URI.
///
/// This is the **synchronous** part of diagnostic publishing. It does
/// everything `publish_all_diagnostics` used to do EXCEPT the
/// `client.publish_diagnostics(...).await` call. It must be called while
/// holding a read lock on `ServerStateInner` because it accesses
/// `workspace` (for related-info computation and passage-name spans),
/// `format_diagnostics`, `open_documents`, and `config`.
///
/// Returns a `Vec<(Url, Vec<Diagnostic>)>` ready for
/// [`send_lsp_diagnostics`], which sends them to the client WITHOUT
/// holding any lock.
///
/// ## Task 3 (optimization)
///
/// Previously, `publish_all_diagnostics` was a single async function that
/// held the read lock through the `client.publish_diagnostics(...).await`
/// call, blocking the next write (next keystroke's phase 1). By splitting
/// build (sync, locked) from send (async, lock-free), we:
/// - Eliminate one lock acquisition per keystroke.
/// - Eliminate ~2MB of clones (`open_documents`, `format_diagnostics`,
///   `config`) that phase 2 used to make for phase 3.
/// - Make the LSP client await lock-free.
/// - Get a consistent snapshot (everything read at the same time, no
///   phase 2 / phase 3 time mismatch).
pub(crate) fn build_all_lsp_diagnostics(
    graph_diagnostics: &[knot_core::graph::GraphDiagnostic],
    format_diagnostics: &std::collections::HashMap<
        Url,
        std::collections::HashMap<String, fmt_plugin::PassageDiagnosticGroup>,
    >,
    open_documents: &std::collections::HashMap<Url, String>,
    workspace: &Workspace,
    config: &knot_core::workspace::KnotConfig,
    sigils: &[char],
) -> Vec<(Url, Vec<Diagnostic>)> {
    use std::collections::HashMap as StdHashMap;

    // Group graph diagnostics by file URI
    let mut by_file: StdHashMap<String, Vec<&knot_core::graph::GraphDiagnostic>> =
        StdHashMap::new();
    for gd in graph_diagnostics {
        by_file.entry(gd.file_uri.clone()).or_default().push(gd);
    }

    // Collect all files that should have diagnostics published
    let all_uris: std::collections::HashSet<Url> = open_documents
        .keys()
        .chain(format_diagnostics.keys())
        .cloned()
        .collect();

    let mut result = Vec::with_capacity(all_uris.len());

    for uri in &all_uris {
        let uri_str = uri.to_string();
        let text = open_documents.get(uri).map(|s| s.as_str()).unwrap_or("");

        let mut lsp_diagnostics: Vec<Diagnostic> = Vec::new();

        // Add graph diagnostics for this file
        if let Some(diags) = by_file.get(&uri_str) {
            for gd in diags {
                let default_severity = diagnostic_kind_to_severity(&gd.kind);

                // Check config for severity override or suppression
                let diag_key = format!("{:?}", gd.kind);
                let severity = if let Some(custom) = config.diagnostics.get(&diag_key) {
                    match custom {
                        knot_core::workspace::DiagnosticSeverity::Off => continue, // Suppress
                        knot_core::workspace::DiagnosticSeverity::Error => {
                            DiagnosticSeverity::ERROR
                        }
                        knot_core::workspace::DiagnosticSeverity::Warning => {
                            DiagnosticSeverity::WARNING
                        }
                        knot_core::workspace::DiagnosticSeverity::Info => {
                            DiagnosticSeverity::INFORMATION
                        }
                        knot_core::workspace::DiagnosticSeverity::Hint => DiagnosticSeverity::HINT,
                    }
                } else {
                    default_severity
                };

                // For graph diagnostics, underline only the passage name
                // (not the full header line with tags/metadata). This makes
                // diagnostics more precise and avoids misleading users into
                // thinking the tags or metadata are the problem.
                let range = find_passage_name_range_span_based(text, workspace, &gd.passage_name);

                // Build related information pointing to source or target passages
                let related_information = build_related_information_for_push(
                    open_documents,
                    workspace,
                    &gd.kind,
                    &gd.passage_name,
                    &gd.message,
                    sigils,
                );

                lsp_diagnostics.push(Diagnostic {
                    range,
                    severity: Some(severity),
                    code: Some(NumberOrString::String(format!("{:?}", gd.kind))),
                    source: Some("knot".to_string()),
                    message: gd.message.clone(),
                    related_information,
                    ..Default::default()
                });
            }
        }

        // Add format plugin diagnostics for this file
        if let Some(fmt_diag_groups) = format_diagnostics.get(uri) {
            // M3: cache is now HashMap<String, PassageDiagnosticGroup> keyed
            // by passage name. Sort by passage_offset for deterministic
            // diagnostic ordering (clients typically sort, but being
            // deterministic helps testing and reproducibility).
            let mut sorted_groups: Vec<&fmt_plugin::PassageDiagnosticGroup> =
                fmt_diag_groups.values().collect();
            sorted_groups.sort_by_key(|g| g.passage_offset);
            for group in sorted_groups {
                let offset = group.passage_offset;
                for fd in &group.diagnostics {
                    // Convert passage-relative range to document-absolute range
                    let abs_range = (fd.range.start + offset)..(fd.range.end + offset);
                    let range = byte_range_to_lsp_range(text, &abs_range);

                    let severity = match fd.severity {
                        fmt_plugin::FormatDiagnosticSeverity::Error => DiagnosticSeverity::ERROR,
                        fmt_plugin::FormatDiagnosticSeverity::Warning => {
                            DiagnosticSeverity::WARNING
                        }
                        fmt_plugin::FormatDiagnosticSeverity::Info => {
                            DiagnosticSeverity::INFORMATION
                        }
                        fmt_plugin::FormatDiagnosticSeverity::Hint => DiagnosticSeverity::HINT,
                    };

                    lsp_diagnostics.push(Diagnostic {
                        range,
                        severity: Some(severity),
                        code: Some(NumberOrString::String(format!("format:{}", fd.code))),
                        source: Some("knot".to_string()),
                        message: fd.message.clone(),
                        ..Default::default()
                    });
                }
            }
        }

        result.push((uri.clone(), lsp_diagnostics));
    }

    result
}

/// Send pre-built, **versioned** LSP diagnostics to the client, lock-free.
///
/// This is the **asynchronous** part of diagnostic publishing. It iterates
/// the `Vec<(Url, Option<i32>, Vec<Diagnostic>)>` produced by
/// [`build_all_lsp_diagnostics`] + [`stamp_doc_versions`] and calls
/// `client.publish_diagnostics(..., Some(version)).await` for each URI.
///
/// **No state access** — this function does not touch `ServerStateInner` at
/// all. It can be called WITHOUT holding any lock, which means the LSP
/// client await does not block the next write (next keystroke's phase 1).
///
/// Fix 2 (versioned publishes): `None` stays `None` (files never opened in
/// the editor — unversioned, identical to the pre-Fix-2 behavior); files
/// with a known LSP version publish with `Some(version)` so the client can
/// discard a stale push that lands after a fresher one (e.g. the analysis
/// worker's slower cycle landing after a synchronous reindex publish).
///
/// See [`build_all_lsp_diagnostics`] for the Task 3 rationale.
pub(crate) async fn send_lsp_diagnostics(
    client: &tower_lsp::Client,
    prebuilt: Vec<(Url, Option<i32>, Vec<Diagnostic>)>,
) {
    for (uri, version, lsp_diagnostics) in prebuilt {
        client
            .publish_diagnostics(uri, lsp_diagnostics, version)
            .await;
    }
}

/// Stamp each URI's diagnostics with the authoritative LSP version from
/// `doc_versions` (Fix 2). Must be called while the lock that produced the
/// diagnostics is still held, so the stamp and the diagnostics are from the
/// same state snapshot. URIs with no known version (never opened in the
/// editor, only indexed) keep `None` — unversioned, like before Fix 2.
///
/// **`version: null` semantics (R2-9A, round 2).** The `doc_versions`
/// map only carries versions for documents opened via `textDocument/didOpen`
/// (the client's LSP version). Files the server indexed or watched but the
/// editor never opened get `None` — serialized as `version: null`. This is
/// LSP-legal (version is optional on `publishDiagnostics`) but observable:
/// a client tracking versions sees a null → versioned transition when the
/// file is later opened in the editor. That is by design, not a bug — see
/// ARCHITECTURE.md's protocol notes.
pub(crate) fn stamp_doc_versions(
    inner: &crate::state::ServerStateInner,
    prebuilt: Vec<(Url, Vec<Diagnostic>)>,
) -> Vec<(Url, Option<i32>, Vec<Diagnostic>)> {
    prebuilt
        .into_iter()
        .map(|(uri, diagnostics)| {
            let version = inner.doc_versions.get(&uri).copied();
            (uri, version, diagnostics)
        })
        .collect()
}

/// Compute the variable sigils for the active format plugin (Task 3 helper).
///
/// Extracted from the repeated pattern in every `publish_all_diagnostics`
/// caller. The sigils are used by `build_related_information_for_push` for
/// variable-name extraction in `UninitializedVariable` diagnostics.
pub(crate) fn compute_sigils(
    registry: &fmt_plugin::FormatRegistry,
    workspace: &Workspace,
) -> Vec<char> {
    let format = workspace.resolve_format();
    registry
        .get(&format)
        .map(|p| p.variable_sigils().iter().map(|s| s.sigil).collect())
        .unwrap_or_default()
}

// ===========================================================================
// Diagnostic severity mapping
// ===========================================================================

/// Map a `DiagnosticKind` to its default LSP `DiagnosticSeverity`.
pub(crate) fn diagnostic_kind_to_severity(kind: &DiagnosticKind) -> DiagnosticSeverity {
    match kind {
        DiagnosticKind::BrokenLink => DiagnosticSeverity::WARNING,
        DiagnosticKind::UnreachablePassage => DiagnosticSeverity::WARNING,
        DiagnosticKind::UninitializedVariable => DiagnosticSeverity::WARNING,
        DiagnosticKind::UnusedVariable => DiagnosticSeverity::HINT,
        DiagnosticKind::RedundantWrite => DiagnosticSeverity::HINT,
        DiagnosticKind::DuplicateStoryData => DiagnosticSeverity::ERROR,
        DiagnosticKind::MissingStoryData => DiagnosticSeverity::WARNING,
        DiagnosticKind::MissingStartPassage => DiagnosticSeverity::ERROR,
        DiagnosticKind::UnsupportedFormat => DiagnosticSeverity::ERROR,
        DiagnosticKind::DuplicatePassageName => DiagnosticSeverity::ERROR,
        DiagnosticKind::EmptyPassage => DiagnosticSeverity::HINT,
        DiagnosticKind::DeadEndPassage => DiagnosticSeverity::INFORMATION,
        DiagnosticKind::InvalidPassageName => DiagnosticSeverity::WARNING,
        DiagnosticKind::ComplexPassage => DiagnosticSeverity::HINT,
        DiagnosticKind::LargePassage => DiagnosticSeverity::HINT,
        DiagnosticKind::MissingStartLink => DiagnosticSeverity::WARNING,
        // Format-delegated variable diagnostics — all HINTs because
        // SugarCube variables are persistent game state; other formats
        // have their own persistence models.
        DiagnosticKind::VariableAvailabilityHint => DiagnosticSeverity::HINT,
        DiagnosticKind::UnusedVariableHint => DiagnosticSeverity::HINT,
        DiagnosticKind::RedundantWriteHint => DiagnosticSeverity::HINT,
        DiagnosticKind::UnknownPropertyHint => DiagnosticSeverity::HINT,
    }
}

// ===========================================================================
// Format-delegated variable analysis
// ===========================================================================

/// Compute format-delegated variable diagnostics using the active format plugin.
///
/// This is the preferred path for variable analysis. It delegates to the
/// format plugin's `build_state_variable_registry()` and
/// `compute_variable_diagnostics()` methods, which understand the
/// format-specific variable semantics (e.g., SugarCube's `State.variables`
/// persistence model).
///
/// Returns a list of `FormatVariableDiagnostic` that can be passed to
/// `AnalysisEngine::analyze_with_format_diagnostics()`.
pub(crate) fn compute_format_variable_diagnostics(
    workspace: &Workspace,
    registry: &fmt_plugin::FormatRegistry,
    format: &StoryFormat,
) -> Vec<knot_core::FormatVariableDiagnostic> {
    use knot_core::graph::DiagnosticKind;
    use knot_formats::types::VariableDiagnosticKind;

    let start_passage = workspace
        .metadata
        .as_ref()
        .map(|m| m.start_passage.as_str())
        .unwrap_or("Start");

    let Some(plugin) = registry.get(format) else {
        return Vec::new();
    };

    let state_registry = plugin.build_state_variable_registry(workspace);
    let var_diagnostics =
        plugin.compute_variable_diagnostics(workspace, start_passage, &state_registry);

    // Convert format-specific VariableDiagnostic → core FormatVariableDiagnostic
    var_diagnostics
        .into_iter()
        .map(|vd| {
            let kind = match vd.kind {
                VariableDiagnosticKind::VariableAvailabilityHint => {
                    DiagnosticKind::VariableAvailabilityHint
                }
                VariableDiagnosticKind::UnusedVariableHint => DiagnosticKind::UnusedVariableHint,
                VariableDiagnosticKind::RedundantWriteHint => DiagnosticKind::RedundantWriteHint,
                VariableDiagnosticKind::UnknownPropertyHint => DiagnosticKind::UnknownPropertyHint,
            };
            knot_core::FormatVariableDiagnostic {
                passage_name: vd.passage_name,
                file_uri: vd.file_uri,
                kind,
                message: vd.message,
            }
        })
        .collect()
}

/// Run analysis with format-delegated variable diagnostics.
///
/// This is the preferred way to run analysis in the server. It first runs
/// the core analysis (broken links, unreachable passages, etc.), then
/// appends format-specific variable diagnostics computed by the active
/// format plugin.
pub(crate) fn analyze_with_format_vars(
    workspace: &Workspace,
    registry: &fmt_plugin::FormatRegistry,
) -> Vec<knot_core::graph::GraphDiagnostic> {
    let format = workspace.resolve_format();
    let format_var_diags = compute_format_variable_diagnostics(workspace, registry, &format);
    let mut diagnostics =
        AnalysisEngine::analyze_with_format_diagnostics(workspace, format_var_diags);

    // Emit UnsupportedFormat diagnostic when the story format is "Core"
    // (meaning no recognized format was detected). This alerts the user
    // that format-specific features (macros, variables, etc.) won't work.
    if format == knot_core::passage::StoryFormat::Core {
        if let Some(story_data) = workspace.metadata.as_ref() {
            // There is a StoryData but the format wasn't recognized
            let format_display = match &story_data.format {
                knot_core::passage::StoryFormat::Core => "Core (no format specified)".to_string(),
                other => other.to_string(),
            };
            diagnostics.push(knot_core::graph::GraphDiagnostic {
                passage_name: "StoryData".to_string(),
                file_uri: String::new(),
                kind: knot_core::graph::DiagnosticKind::UnsupportedFormat,
                message: format!(
                    "Story format '{}' is not supported. Supported formats: SugarCube, Harlowe, Chapbook, Snowman.",
                    format_display
                ),
            });
        } else if workspace.passage_count() > 0 {
            // No StoryData at all, but there are passages — the user should
            // add a StoryData passage to declare a story format so that
            // format-specific features (macros, variables, etc.) work.
            diagnostics.push(knot_core::graph::GraphDiagnostic {
                passage_name: String::new(),
                file_uri: String::new(),
                kind: knot_core::graph::DiagnosticKind::UnsupportedFormat,
                message: "No StoryData passage found. Add a StoryData passage to declare a story format (SugarCube, Harlowe, Chapbook, or Snowman) for format-specific features.".to_string(),
            });
        }
    }

    diagnostics
}

// ===========================================================================
// Related Information helpers
// ===========================================================================

/// Build related information for push diagnostics (publish_all_diagnostics).
pub(crate) fn build_related_information_for_push(
    open_documents: &HashMap<Url, String>,
    workspace: &Workspace,
    kind: &DiagnosticKind,
    passage_name: &str,
    _message: &str,
    sigils: &[char],
) -> Option<Vec<DiagnosticRelatedInformation>> {
    match kind {
        DiagnosticKind::BrokenLink => {
            // Point to the passage that contains the broken link
            find_link_locations(workspace, open_documents, passage_name)
        }
        DiagnosticKind::UnreachablePassage => {
            // Point to passages that should link to this one
            find_definition_location(workspace, open_documents, passage_name)
        }
        DiagnosticKind::DuplicatePassageName => {
            // Point to all definitions of this passage name
            find_all_definition_locations(workspace, open_documents, passage_name)
        }
        DiagnosticKind::UninitializedVariable => {
            // Point to where the variable is first read
            let var_name = extract_variable_name(_message, sigils);
            find_variable_read_locations(
                workspace,
                passage_name,
                var_name.as_deref(),
                open_documents,
            )
        }
        _ => None,
    }
}

/// Find locations of links to a given passage name (for broken link related info).
///
/// Uses the workspace's already-parsed `passage.links` data instead of
/// re-scanning the source text for `[[`/`]]`. Each link's `span` field
/// provides the exact byte range, which is converted to an LSP Range via
/// `byte_range_to_lsp_range()`. Falls back to line-based scanning when
/// a document isn't in the workspace.
pub(crate) fn find_link_locations(
    workspace: &Workspace,
    open_documents: &HashMap<Url, String>,
    passage_name: &str,
) -> Option<Vec<DiagnosticRelatedInformation>> {
    let mut related = Vec::new();
    for doc in workspace.documents() {
        let text = match open_documents.get(&doc.uri) {
            Some(t) => t,
            None => continue,
        };
        for passage in &doc.passages {
            for link in &passage.links {
                if link.target.trim() == passage_name {
                    let range = byte_range_to_lsp_range(text, &passage.abs_range(&link.span));
                    related.push(DiagnosticRelatedInformation {
                        location: Location {
                            uri: doc.uri.clone(),
                            range,
                        },
                        message: format!("Link to '{}'", passage_name),
                    });
                }
            }
        }
    }
    if related.is_empty() {
        None
    } else {
        Some(related)
    }
}

/// Find the definition location of a passage (for unreachable passage related info).
///
/// Uses `workspace.find_passage(name)` to locate the passage and its
/// `header_name_span` (or `passage.span` as fallback) for the LSP Range.
pub(crate) fn find_definition_location(
    workspace: &Workspace,
    open_documents: &HashMap<Url, String>,
    passage_name: &str,
) -> Option<Vec<DiagnosticRelatedInformation>> {
    if let Some((doc, passage)) = workspace.find_passage(passage_name) {
        let text = open_documents.get(&doc.uri)?;
        let range = if let Some(ref name_span) = passage.header_name_span {
            byte_range_to_lsp_range(text, &passage.abs_range(name_span))
        } else {
            // Fallback: compute the full header line range from passage.span.start
            let span_start = passage.abs_offset(passage.span.start).min(text.len());
            let header_end = text[span_start..]
                .find('\n')
                .map(|n| span_start + n)
                .unwrap_or(passage.abs_offset(passage.span.end).min(text.len()));
            byte_range_to_lsp_range(text, &(span_start..header_end))
        };
        return Some(vec![DiagnosticRelatedInformation {
            location: Location {
                uri: doc.uri.clone(),
                range,
            },
            message: format!("Definition of '{}'", passage_name),
        }]);
    }
    None
}

/// Find all definition locations of a passage name (for duplicate passage diagnostics).
///
/// Uses workspace passage data to locate all passages with the given name,
/// using `header_name_span` (or `passage.span` as fallback) for the LSP Range.
pub(crate) fn find_all_definition_locations(
    workspace: &Workspace,
    open_documents: &HashMap<Url, String>,
    passage_name: &str,
) -> Option<Vec<DiagnosticRelatedInformation>> {
    let mut related = Vec::new();
    for doc in workspace.documents() {
        let text = match open_documents.get(&doc.uri) {
            Some(t) => t,
            None => continue,
        };
        for passage in &doc.passages {
            if passage.name == passage_name {
                let range = if let Some(ref name_span) = passage.header_name_span {
                    byte_range_to_lsp_range(text, &passage.abs_range(name_span))
                } else {
                    let span_start = passage.abs_offset(passage.span.start).min(text.len());
                    let header_end = text[span_start..]
                        .find('\n')
                        .map(|n| span_start + n)
                        .unwrap_or(passage.abs_offset(passage.span.end).min(text.len()));
                    byte_range_to_lsp_range(text, &(span_start..header_end))
                };
                related.push(DiagnosticRelatedInformation {
                    location: Location {
                        uri: doc.uri.clone(),
                        range,
                    },
                    message: format!("Definition of '{}'", passage_name),
                });
            }
        }
    }
    if related.is_empty() {
        None
    } else {
        Some(related)
    }
}

/// Find locations where a variable is read (for uninitialized variable diagnostics).
///
/// Uses the already-parsed `passage.vars` from the workspace instead of
/// re-scanning for `$` patterns, which would be SugarCube-specific. The
/// format plugin populates `passage.vars` during parsing with the correct
/// variable names and locations for whichever format is active.
pub(crate) fn find_variable_read_locations(
    workspace: &Workspace,
    _passage_name: &str,
    variable_name: Option<&str>,
    open_documents: &std::collections::HashMap<Url, String>,
) -> Option<Vec<DiagnosticRelatedInformation>> {
    let mut related = Vec::new();

    // Search across all passages for read locations of the variable
    for doc in workspace.documents() {
        let text = match open_documents.get(&doc.uri) {
            Some(t) => t,
            None => continue,
        };

        for passage in &doc.passages {
            for var in &passage.vars {
                if var.kind != knot_core::passage::VarKind::Read {
                    continue;
                }
                if let Some(filter) = variable_name
                    && var.name != filter
                {
                    continue;
                }

                // Use the span-based byte offset to compute an accurate
                // LSP Position (handles multi-byte characters correctly).
                let pos = byte_offset_to_position(
                    text,
                    passage.abs_offset(var.span.start).min(text.len()),
                );

                related.push(DiagnosticRelatedInformation {
                    location: Location {
                        uri: doc.uri.clone(),
                        range: Range {
                            start: pos,
                            end: pos,
                        },
                    },
                    message: format!(
                        "Variable {} is read in passage '{}'",
                        var.name, passage.name
                    ),
                });
            }
        }
    }

    if related.is_empty() {
        None
    } else {
        Some(related)
    }
}

// ===========================================================================
// Special passage seed supplementation
// ===========================================================================

/// Supplement the core seed set with variables initialized by format-specific
/// special passages (e.g., SugarCube's `StoryInit`).
///
/// The core `AnalysisEngine::collect_special_passage_initializers()` only finds
/// variables that are directly assigned in special passages discovered during
/// workspace indexing. However, the format plugin may know about additional
/// variables that are implicitly seeded (e.g., via `State.variables` assignments
/// in special passages that the core dataflow doesn't track as "persistent
/// inits"). This function closes that gap by querying the format plugin's
/// `special_passage_seed_variables()` and merging the results into the seed set.
pub(crate) fn supplement_seed_with_format_specials(
    mut core_seed: knot_core::analysis::InitSet,
    workspace: &Workspace,
    registry: &fmt_plugin::FormatRegistry,
    format: StoryFormat,
) -> knot_core::analysis::InitSet {
    if let Some(plugin) = registry.get(&format) {
        let format_seeds = plugin.special_passage_seed_variables(workspace);
        core_seed.extend(format_seeds);
    }
    core_seed
}
