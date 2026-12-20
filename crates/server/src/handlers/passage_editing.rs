//! GUI passage editing requests — Tiers A, B, C of the Story Map editing
//! surface.
//!
//! The Story Map webview owns structure and metadata; passage *body* text
//! stays in the code editor (per the session's "no 1:1 equivalence"
//! scope). Every write here flows through the same battle-tested
//! pipeline as position saves: compute `TextEdit`s against
//! `open_documents` text under the write lock, release the lock, then
//! `client.apply_edit` — the LSP client applies the edits and
//! `did_change` re-syncs the server. No optimistic buffer mutation.
//!
//! - **Tier A** — `knot/updatePassageMetadata`: tags / color / group /
//!   size / manual `reachable` link / position on one passage.
//! - **Tier B** — `knot/createPassage`, `knot/deletePassage`,
//!   `knot/renamePassage` (rename also rewrites manual `reachable`
//!   declarations naming the old passage), `knot/movePassage`
//!   (relocates a passage block to another existing twee file).
//! - **Tier C** — `knot/setStartPassage` (surgical StoryData `start`
//!   rewrite).

use crate::handlers::helpers;
use crate::handlers::navigation::ReferenceTarget;
use crate::lsp_ext::*;
use crate::state::ServerState;
use lsp_types::{TextEdit as LspTextEdit, WorkspaceEdit};
use std::collections::HashMap;
use url::Url;

impl ServerState {
    // -----------------------------------------------------------------------
    // Tier A — knot/updatePassageMetadata
    // -----------------------------------------------------------------------

    /// `knot/updatePassageMetadata` — edit one passage's header metadata
    /// from the Story Map inspector.
    ///
    /// Applies the three-state field semantics of
    /// [`helpers::HeaderEdits`] to the passage's header line and applies
    /// the single-line replacement through the standard edit pipeline.
    pub async fn knot_update_passage_metadata(
        &self,
        params: KnotUpdatePassageMetadataParams,
    ) -> Result<KnotUpdatePassageMetadataResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if !params.workspace_uri.is_empty() {
            let root = &inner.workspace.root_uri;
            if params.workspace_uri != root.to_string() {
                tracing::warn!(
                    "knot/updatePassageMetadata: workspace_uri '{}' doesn't match server root '{}' — using server root",
                    params.workspace_uri,
                    root
                );
            }
        }

        // A declared manual link source must be a legal passage name (it
        // may not exist yet — that's flagged by diagnostics, not rejected
        // here — but it must at least survive a header round-trip).
        if let Some(Some(source)) = params.reachable.as_ref()
            && let Err(e) = helpers::validate_passage_name(source)
        {
            return Ok(KnotUpdatePassageMetadataResponse {
                success: false,
                new_header: None,
                error: Some(format!("Invalid manual link source: {}", e)),
            });
        }

        let Some(file_uri) = inner.workspace.find_passage_file_uri(&params.passage_name) else {
            return Ok(KnotUpdatePassageMetadataResponse {
                success: false,
                new_header: None,
                error: Some(format!(
                    "Passage '{}' not found in workspace",
                    params.passage_name
                )),
            });
        };

        let Some(text) = inner.open_documents.get(&file_uri) else {
            return Ok(KnotUpdatePassageMetadataResponse {
                success: false,
                new_header: None,
                error: Some(format!(
                    "File text not available for passage '{}' ({})",
                    params.passage_name, file_uri
                )),
            });
        };

        // Single header-line pass — first match wins (the established
        // convention for duplicate passage names).
        let mut edit: Option<(u32, String)> = None;
        for (line_idx, line) in text.lines().enumerate() {
            if !line.starts_with("::") {
                continue;
            }
            let name = helpers::parse_passage_name_from_header(&line[2..]);
            if name == params.passage_name {
                let edits = helpers::HeaderEdits {
                    position: params.position.map(|p| (p.x, p.y)),
                    group: params.group.as_ref().map(|g| g.as_deref()),
                    color: params.color.as_ref().map(|c| c.as_deref()),
                    size: params.size.map(|s| s.map(|v| (v.width, v.height))),
                    reachable: params.reachable.as_ref().map(|r| r.as_deref()),
                    tags: params.tags.as_deref(),
                };
                match helpers::update_passage_header(line, edits) {
                    Ok(new_line) => {
                        edit = Some((line_idx as u32, new_line));
                    }
                    Err(e) => {
                        return Ok(KnotUpdatePassageMetadataResponse {
                            success: false,
                            new_header: None,
                            error: Some(e),
                        });
                    }
                }
                break;
            }
        }

        let Some((line_idx, new_line)) = edit else {
            return Ok(KnotUpdatePassageMetadataResponse {
                success: false,
                new_header: None,
                error: Some(format!(
                    "Could not find header line for passage '{}' in file {}",
                    params.passage_name, file_uri
                )),
            });
        };

        let old_line = text
            .lines()
            .nth(line_idx as usize)
            .unwrap_or_default()
            .to_string();

        let changes: HashMap<Url, Vec<LspTextEdit>> = HashMap::from([(
            file_uri.clone(),
            vec![LspTextEdit {
                range: lsp_types::Range {
                    start: lsp_types::Position {
                        line: line_idx,
                        character: 0,
                    },
                    end: lsp_types::Position {
                        line: line_idx,
                        character: helpers::utf16_len(&old_line),
                    },
                },
                new_text: new_line.clone(),
            }],
        )]);

        drop(inner);

        let workspace_edit = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            tracing::error!("knot/updatePassageMetadata: failed to apply edit: {}", e);
            return Ok(KnotUpdatePassageMetadataResponse {
                success: false,
                new_header: None,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        tracing::info!(
            "knot/updatePassageMetadata: updated '{}'",
            params.passage_name
        );

        Ok(KnotUpdatePassageMetadataResponse {
            success: true,
            new_header: Some(new_line),
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // knot/bulkUpdateMetadata — atomic multi-passage metadata editing
    // -----------------------------------------------------------------------

    /// `knot/bulkUpdateMetadata` — apply one metadata patch to many
    /// passages in a single atomic request.
    ///
    /// Used by the Story Map for group create/rename/dissolve and
    /// multi-select tag/color/group/size edits. Mirrors the edit-grouping
    /// strategy of `knot/updatePositions`: resolve each passage to its
    /// file, do ONE header-line pass per file, then apply everything as a
    /// single `WorkspaceEdit` — so bulk edits cause one refresh instead of
    /// N sequential round-trips. Field semantics are identical to
    /// `knot/updatePassageMetadata` (three-state patch).
    pub async fn knot_bulk_update_metadata(
        &self,
        params: KnotBulkUpdateMetadataParams,
    ) -> Result<KnotBulkUpdateMetadataResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if !params.workspace_uri.is_empty() {
            let root = &inner.workspace.root_uri;
            if params.workspace_uri != root.to_string() {
                tracing::warn!(
                    "knot/bulkUpdateMetadata: workspace_uri '{}' doesn't match server root '{}' — using server root",
                    params.workspace_uri,
                    root
                );
            }
        }

        if params.passage_names.is_empty() {
            return Ok(KnotBulkUpdateMetadataResponse {
                success: false,
                updated_count: 0,
                errors: vec!["No passages listed for bulk update".to_string()],
            });
        }

        // Tags are validated once up-front — the header writer would
        // otherwise fail per-passage with the same error N times.
        if let Some(tags) = params.tags.as_deref() {
            for tag in tags {
                if let Err(e) = helpers::validate_tag(tag) {
                    return Ok(KnotBulkUpdateMetadataResponse {
                        success: false,
                        updated_count: 0,
                        errors: vec![e],
                    });
                }
            }
        }
        if let Some(add_tags) = params.add_tags.as_deref() {
            for tag in add_tags {
                if let Err(e) = helpers::validate_tag(tag) {
                    return Ok(KnotBulkUpdateMetadataResponse {
                        success: false,
                        updated_count: 0,
                        errors: vec![e],
                    });
                }
            }
        }

        // Resolve each passage to its file, then group by file.
        let mut updates_by_file: HashMap<Url, Vec<String>> = HashMap::new();
        let mut errors: Vec<String> = Vec::new();
        for name in &params.passage_names {
            match inner.workspace.find_passage_file_uri(name) {
                Some(file_uri) => updates_by_file
                    .entry(file_uri)
                    .or_default()
                    .push(name.clone()),
                None => errors.push(format!("Passage '{}' not found in workspace", name)),
            }
        }

        let mut changes: HashMap<Url, Vec<LspTextEdit>> = HashMap::new();
        let mut updated_count: u32 = 0;

        for (file_uri, names) in &updates_by_file {
            let Some(text) = inner.open_documents.get(file_uri) else {
                for name in names {
                    errors.push(format!(
                        "File text not available for passage '{}' ({})",
                        name, file_uri
                    ));
                }
                continue;
            };

            let pending: std::collections::HashSet<&str> =
                names.iter().map(|s| s.as_str()).collect();
            let mut found: std::collections::HashSet<String> = std::collections::HashSet::new();

            // Single header-line pass per file; first header per name wins
            // (the established duplicate-name convention).
            for (line_idx, line) in text.lines().enumerate() {
                if !line.starts_with("::") {
                    continue;
                }
                let name = helpers::parse_passage_name_from_header(&line[2..]);
                if !pending.contains(name.as_str()) || !found.insert(name.clone()) {
                    continue;
                }

                let computed_tags: Option<Vec<String>> = if params.tags.is_none()
                    && (params.add_tags.is_some() || params.remove_tags.is_some())
                {
                    let mut tags = helpers::extract_tags_from_header(line);
                    if let Some(remove) = params.remove_tags.as_deref() {
                        tags.retain(|t| !remove.iter().any(|r| r == t));
                    }
                    if let Some(add) = params.add_tags.as_deref() {
                        for t in add {
                            if !tags.iter().any(|e| e == t) {
                                tags.push(t.clone());
                            }
                        }
                    }
                    Some(tags)
                } else {
                    None
                };

                let edits = helpers::HeaderEdits {
                    position: None,
                    group: params.group.as_ref().map(|g| g.as_deref()),
                    color: params.color.as_ref().map(|c| c.as_deref()),
                    size: params
                        .size
                        .as_ref()
                        .map(|s| s.as_ref().map(|v| (v.width, v.height))),
                    reachable: None,
                    tags: params.tags.as_deref().or(computed_tags.as_deref()),
                };
                match helpers::update_passage_header(line, edits) {
                    Ok(new_line) => {
                        changes
                            .entry(file_uri.clone())
                            .or_default()
                            .push(LspTextEdit {
                                range: lsp_types::Range {
                                    start: lsp_types::Position {
                                        line: line_idx as u32,
                                        character: 0,
                                    },
                                    end: lsp_types::Position {
                                        line: line_idx as u32,
                                        character: helpers::utf16_len(line),
                                    },
                                },
                                new_text: new_line,
                            });
                        updated_count += 1;
                    }
                    Err(e) => {
                        errors.push(format!("Passage '{}': {}", name, e));
                    }
                }
            }

            for name in names {
                if !found.contains(name) {
                    errors.push(format!(
                        "Could not find header line for passage '{}' in file {}",
                        name, file_uri
                    ));
                }
            }
        }

        drop(inner);

        if !changes.is_empty() {
            let workspace_edit = WorkspaceEdit {
                changes: Some(changes),
                document_changes: None,
                change_annotations: None,
            };
            if let Err(e) = self.client.apply_edit(workspace_edit).await {
                tracing::error!("knot/bulkUpdateMetadata: failed to apply edit: {}", e);
                return Ok(KnotBulkUpdateMetadataResponse {
                    success: false,
                    updated_count: 0,
                    errors: vec![format!("Failed to apply workspace edit: {}", e)],
                });
            }
        }

        tracing::info!(
            "knot/bulkUpdateMetadata: patched {} passages ({} errors)",
            updated_count,
            errors.len()
        );

        Ok(KnotBulkUpdateMetadataResponse {
            success: errors.is_empty(),
            updated_count,
            errors,
        })
    }

    // -----------------------------------------------------------------------
    // Tier B — knot/createPassage
    // -----------------------------------------------------------------------

    /// `knot/createPassage` — append a new passage to a twee file.
    ///
    /// Target-file policy when the request doesn't name one: the file
    /// containing StoryData, else the file with the most passages, else
    /// any open document. The passage text carries the creation tags and
    /// the graph-canvas position so the node appears exactly where the
    /// author created it.
    pub async fn knot_create_passage(
        &self,
        params: KnotCreatePassageParams,
    ) -> Result<KnotCreatePassageResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if !params.workspace_uri.is_empty() {
            let root = &inner.workspace.root_uri;
            if params.workspace_uri != root.to_string() {
                tracing::warn!(
                    "knot/createPassage: workspace_uri '{}' doesn't match server root '{}' — using server root",
                    params.workspace_uri,
                    root
                );
            }
        }

        if let Err(e) = helpers::validate_passage_name(&params.name) {
            return Ok(KnotCreatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(e),
            });
        }
        if inner
            .workspace
            .find_passage_file_uri(&params.name)
            .is_some()
        {
            return Ok(KnotCreatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "A passage named '{}' already exists in the workspace",
                    params.name
                )),
            });
        }
        if let Some(tags) = params.tags.as_deref() {
            for tag in tags {
                if let Err(e) = helpers::validate_tag(tag) {
                    return Ok(KnotCreatePassageResponse {
                        success: false,
                        file: None,
                        line: None,
                        error: Some(e),
                    });
                }
            }
        }

        // ── Target file resolution ─────────────────────────────────────
        // `target_file` (a file URI) wins when present. Three cases:
        //   1. The file is in the text cache → normal append path.
        //   2. The file exists on disk but isn't cached (watcher missed it,
        //      e.g. just created) → read from disk and append.
        //   3. `create_file` is set and the file doesn't exist → create it
        //      atomically with the passage via a `CreateFile` document
        //      change ahead of the `Edit` (one WorkspaceEdit — no
        //      half-created files on failure).
        let (target_uri, file_text, needs_create): (Option<Url>, Option<String>, bool) =
            match params.target_file.as_deref() {
                Some(f) => {
                    let Ok(uri) = f.parse::<Url>() else {
                        return Ok(KnotCreatePassageResponse {
                            success: false,
                            file: None,
                            line: None,
                            error: Some(format!("Invalid target file URI: {}", f)),
                        });
                    };
                    if let Some(text) = inner.open_documents.get(&uri).cloned() {
                        (Some(uri), Some(text), false)
                    } else if let Ok(path) = uri.to_file_path()
                        && path.exists()
                        && let Ok(text) = std::fs::read_to_string(&path)
                    {
                        (Some(uri), Some(text), false)
                    } else if params.create_file.unwrap_or(false) {
                        (Some(uri), None, true)
                    } else {
                        return Ok(KnotCreatePassageResponse {
                            success: false,
                            file: None,
                            line: None,
                            error: Some(format!("Target file not found: {}", f)),
                        });
                    }
                }
                None => {
                    let uri = inner
                        .workspace
                        .find_passage_file_uri("StoryData")
                        .or_else(|| {
                            inner
                                .workspace
                                .documents()
                                .max_by_key(|doc| doc.passages.len())
                                .map(|doc| doc.uri.clone())
                        });
                    match uri {
                        Some(u) => {
                            let text = inner.open_documents.get(&u).cloned();
                            (Some(u), text, false)
                        }
                        None => (None, None, false),
                    }
                }
            };

        let Some(file_uri) = target_uri else {
            return Ok(KnotCreatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some("No twee files in the workspace — create a file first".to_string()),
            });
        };

        // ── New-file validation ────────────────────────────────────────
        // The path must stay inside the workspace root and be a twee file.
        if needs_create {
            let root = inner.workspace.root_uri.to_file_path().ok();
            let target_path = file_uri.to_file_path().ok();
            let (Some(root), Some(target)) = (root, target_path) else {
                return Ok(KnotCreatePassageResponse {
                    success: false,
                    file: None,
                    line: None,
                    error: Some("Cannot create a file outside the workspace".to_string()),
                });
            };
            let ext_ok = target
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e == "twee" || e == "tw");
            if !ext_ok {
                return Ok(KnotCreatePassageResponse {
                    success: false,
                    file: None,
                    line: None,
                    error: Some("New file must end in '.twee' or '.tw'".to_string()),
                });
            }
            if !target.starts_with(&root) {
                return Ok(KnotCreatePassageResponse {
                    success: false,
                    file: None,
                    line: None,
                    error: Some("New file must be inside the workspace root".to_string()),
                });
            }
        }

        let text = file_text.unwrap_or_default();

        // ── Build the passage text ─────────────────────────────────────
        let mut header = format!(":: {}", params.name);
        if let Some(tags) = params.tags.as_deref()
            && !tags.is_empty()
        {
            header.push_str(&format!(" [{}]", tags.join(" ")));
        }
        if params.position.is_some() || params.color.is_some() || params.group.is_some() {
            let edits = helpers::HeaderEdits {
                position: params.position.as_ref().map(|pos| (pos.x, pos.y)),
                color: params.color.as_deref().map(Some),
                group: params.group.as_deref().map(Some),
                ..Default::default()
            };
            // Can't fail on a line we just built with validated tags.
            if let Ok(with_meta) = helpers::update_passage_header(&header, edits) {
                header = with_meta;
            }
        }

        let line_count = text.lines().count() as u32;
        let (insert_line, new_text, header_line) = if text.trim().is_empty() {
            (0u32, format!("{}\n", header), 0u32)
        } else if text.ends_with('\n') {
            (line_count, format!("\n{}\n", header), line_count + 1)
        } else {
            (line_count, format!("\n{}\n", header), line_count)
        };

        let insert_edit = LspTextEdit {
            range: lsp_types::Range {
                start: lsp_types::Position {
                    line: insert_line,
                    character: 0,
                },
                end: lsp_types::Position {
                    line: insert_line,
                    character: 0,
                },
            },
            new_text,
        };

        // ── Optional auto-link from an existing passage ────────────────
        let link_edit: Option<(Url, LspTextEdit)> = if let Some(ref src_name) = params.link_from {
            if let Some(src_uri) = inner.workspace.find_passage_file_uri(src_name) {
                let src_text = if let Some(t) = inner.open_documents.get(&src_uri).cloned() {
                    Some(t)
                } else if let Ok(path) = src_uri.to_file_path()
                    && let Ok(t) = std::fs::read_to_string(&path)
                {
                    Some(t)
                } else {
                    None
                };
                src_text.and_then(|st| {
                    let (src_header, src_end) = find_passage_block_range(&st, src_name)?;
                    let lines: Vec<&str> = st.lines().collect();
                    let mut target_line = src_header as usize;
                    for (idx, l) in lines
                        .iter()
                        .enumerate()
                        .take(src_end as usize)
                        .skip(src_header as usize)
                    {
                        if !l.trim().is_empty() {
                            target_line = idx;
                        }
                    }
                    let line_len = lines
                        .get(target_line)
                        .map(|l| helpers::utf16_len(l))
                        .unwrap_or(0);
                    let edit = LspTextEdit {
                        range: lsp_types::Range {
                            start: lsp_types::Position {
                                line: target_line as u32,
                                character: line_len,
                            },
                            end: lsp_types::Position {
                                line: target_line as u32,
                                character: line_len,
                            },
                        },
                        new_text: format!("\n[[{}]]", params.name),
                    };
                    Some((src_uri, edit))
                })
            } else {
                None
            }
        } else {
            None
        };

        drop(inner);

        // New-file creation goes through `document_changes` so the file is
        // created and the passage appended in ONE atomic WorkspaceEdit —
        // a failure can never leave an empty half-created file behind.
        // The client's file watcher then reports the new file to us via
        // didChangeWatchedFiles(CREATED), which indexes it into the model.
        let workspace_edit = if needs_create {
            use lsp_types::{
                CreateFile, CreateFileOptions, DocumentChangeOperation, DocumentChanges,
                OptionalVersionedTextDocumentIdentifier, ResourceOp, TextDocumentEdit,
            };
            let mut ops = vec![
                DocumentChangeOperation::Op(ResourceOp::Create(CreateFile {
                    uri: file_uri.clone(),
                    options: Some(CreateFileOptions {
                        overwrite: Some(false),
                        ignore_if_exists: Some(true),
                    }),
                    annotation_id: None,
                })),
                DocumentChangeOperation::Edit(TextDocumentEdit {
                    text_document: OptionalVersionedTextDocumentIdentifier {
                        uri: file_uri.clone(),
                        version: None,
                    },
                    edits: vec![lsp_types::OneOf::Left(insert_edit)],
                }),
            ];
            if let Some((src_uri, edit)) = link_edit {
                ops.push(DocumentChangeOperation::Edit(TextDocumentEdit {
                    text_document: OptionalVersionedTextDocumentIdentifier {
                        uri: src_uri,
                        version: None,
                    },
                    edits: vec![lsp_types::OneOf::Left(edit)],
                }));
            }
            WorkspaceEdit {
                changes: None,
                document_changes: Some(DocumentChanges::Operations(ops)),
                change_annotations: None,
            }
        } else {
            let mut changes: HashMap<Url, Vec<LspTextEdit>> =
                HashMap::from([(file_uri.clone(), vec![insert_edit])]);
            if let Some((src_uri, edit)) = link_edit {
                let entry = changes.entry(src_uri).or_default();
                entry.push(edit);
                entry.sort_by_key(|e| (e.range.start.line, e.range.start.character));
            }
            WorkspaceEdit {
                changes: Some(changes),
                document_changes: None,
                change_annotations: None,
            }
        };

        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            tracing::error!("knot/createPassage: failed to apply edit: {}", e);
            return Ok(KnotCreatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        tracing::info!(
            "knot/createPassage: created '{}' in {}{}",
            params.name,
            file_uri,
            if needs_create { " (new file)" } else { "" }
        );

        Ok(KnotCreatePassageResponse {
            success: true,
            file: Some(file_uri.to_string()),
            line: Some(header_line),
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // Tier B — knot/movePassage
    // -----------------------------------------------------------------------

    /// `knot/movePassage` — move one passage's whole block (header + body,
    /// metadata verbatim) from its current file to another existing twee
    /// file.
    ///
    /// Composition of the Tier B create/delete machinery: the block is
    /// excised from the source file exactly like `knot/deletePassage`
    /// (WITHOUT link stripping — the name survives the move, so every
    /// link stays valid) and appended to the target file with the same
    /// separator logic as `knot/createPassage`, all inside ONE atomic
    /// `WorkspaceEdit` (two files, two edits — a failure applies neither
    /// half). Tags, position, group, color, size and the manual
    /// `reachable` declaration travel with the header line verbatim;
    /// only the passage's file changes.
    pub async fn knot_move_passage(
        &self,
        params: KnotMovePassageParams,
    ) -> Result<KnotMovePassageResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if !params.workspace_uri.is_empty() {
            let root = &inner.workspace.root_uri;
            if params.workspace_uri != root.to_string() {
                tracing::warn!(
                    "knot/movePassage: workspace_uri '{}' doesn't match server root '{}' — using server root",
                    params.workspace_uri,
                    root
                );
            }
        }

        let Ok(target_uri) = params.target_file.parse::<Url>() else {
            return Ok(KnotMovePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!("Invalid target file URI: {}", params.target_file)),
            });
        };

        let Some(source_uri) = inner.workspace.find_passage_file_uri(&params.passage_name) else {
            return Ok(KnotMovePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "Passage '{}' not found in workspace",
                    params.passage_name
                )),
            });
        };

        // Same file — nothing to do. The host treats this as a skip when
        // it fans a multi-select move out into per-passage requests.
        if source_uri == target_uri {
            return Ok(KnotMovePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "Passage '{}' already lives in that file",
                    params.passage_name
                )),
            });
        }

        // ── Text resolution for both ends ──────────────────────────────
        // The open-documents cache first, then disk — the same policy as
        // `knot/createPassage`'s target-file resolution (a just-created
        // file the watcher hasn't reported yet still works).
        let source_text = if let Some(t) = inner.open_documents.get(&source_uri).cloned() {
            Some(t)
        } else if let Ok(path) = source_uri.to_file_path()
            && let Ok(text) = std::fs::read_to_string(&path)
        {
            Some(text)
        } else {
            None
        };
        let Some(source_text) = source_text else {
            return Ok(KnotMovePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "File text not available for passage '{}' ({})",
                    params.passage_name, source_uri
                )),
            });
        };

        let target_text = if let Some(t) = inner.open_documents.get(&target_uri).cloned() {
            Some(t)
        } else if let Ok(path) = target_uri.to_file_path()
            && path.exists()
            && let Ok(text) = std::fs::read_to_string(&path)
        {
            Some(text)
        } else {
            None
        };
        let Some(target_text) = target_text else {
            return Ok(KnotMovePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "Target file not found (or unreadable): {}",
                    params.target_file
                )),
            });
        };

        // ── Locate the passage block in the source (delete's scan) ────
        let mut header_line: Option<u32> = None;
        let mut end_line: u32 = source_text.lines().count() as u32;
        let mut seen_header = false;
        for (i, line) in source_text.lines().enumerate() {
            if !line.starts_with("::") {
                continue;
            }
            if !seen_header {
                let name = helpers::parse_passage_name_from_header(&line[2..]);
                if name == params.passage_name {
                    header_line = Some(i as u32);
                    seen_header = true;
                }
            } else {
                end_line = i as u32;
                break;
            }
        }

        let Some(header_line) = header_line else {
            return Ok(KnotMovePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "Could not find header line for passage '{}' in file {}",
                    params.passage_name, source_uri
                )),
            });
        };

        // ── Extract the block (header + body), dropping trailing ──────
        // blank separator lines so the append writes exactly one.
        let mut block_lines: Vec<&str> = source_text
            .lines()
            .skip(header_line as usize)
            .take((end_line - header_line) as usize)
            .collect();
        while block_lines.len() > 1 && block_lines.last().is_some_and(|l| l.trim().is_empty()) {
            block_lines.pop();
        }
        let block_text = block_lines.join("\n");

        // ── Append position in the target (create's separator logic) ──
        let target_line_count = target_text.lines().count() as u32;
        let (insert_line, new_text, moved_header_line): (u32, String, u32) =
            if target_text.trim().is_empty() {
                (0u32, format!("{}\n", block_text), 0u32)
            } else if target_text.ends_with('\n') {
                (
                    target_line_count,
                    format!("\n{}\n", block_text),
                    target_line_count + 1,
                )
            } else {
                (
                    target_line_count,
                    format!("\n{}\n", block_text),
                    target_line_count,
                )
            };

        // ── One atomic WorkspaceEdit: cut from the source, paste to the
        // target — a failure applies neither half.
        let changes: HashMap<Url, Vec<LspTextEdit>> = HashMap::from([
            (
                source_uri.clone(),
                vec![LspTextEdit {
                    range: lsp_types::Range {
                        start: lsp_types::Position {
                            line: header_line,
                            character: 0,
                        },
                        end: lsp_types::Position {
                            line: end_line,
                            character: 0,
                        },
                    },
                    new_text: String::new(),
                }],
            ),
            (
                target_uri.clone(),
                vec![LspTextEdit {
                    range: lsp_types::Range {
                        start: lsp_types::Position {
                            line: insert_line,
                            character: 0,
                        },
                        end: lsp_types::Position {
                            line: insert_line,
                            character: 0,
                        },
                    },
                    new_text,
                }],
            ),
        ]);

        drop(inner);

        let workspace_edit = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            tracing::error!("knot/movePassage: failed to apply edit: {}", e);
            return Ok(KnotMovePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        tracing::info!(
            "knot/movePassage: moved '{}' from {} to {}",
            params.passage_name,
            source_uri,
            target_uri
        );

        Ok(KnotMovePassageResponse {
            success: true,
            file: Some(target_uri.to_string()),
            line: Some(moved_header_line),
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // Tier B — knot/deletePassage
    // -----------------------------------------------------------------------

    /// `knot/deletePassage` — remove a passage's whole block (header +
    /// body) and optionally unwrap wikilinks pointing at it.
    ///
    /// `strip_links` follows Twine's "also remove links to this passage"
    /// behavior, scoped to `[[...]]` wikilinks only: macro-based links
    /// (`<<goto>>`, `<<link>>`) have paired closing tags and body-span
    /// structure that make blind text substitution unsafe, so they are
    /// left to become broken links (the existing quickfixes handle
    /// them).
    pub async fn knot_delete_passage(
        &self,
        params: KnotDeletePassageParams,
    ) -> Result<KnotDeletePassageResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if !params.workspace_uri.is_empty() {
            let root = &inner.workspace.root_uri;
            if params.workspace_uri != root.to_string() {
                tracing::warn!(
                    "knot/deletePassage: workspace_uri '{}' doesn't match server root '{}' — using server root",
                    params.workspace_uri,
                    root
                );
            }
        }

        let Some(file_uri) = inner.workspace.find_passage_file_uri(&params.passage_name) else {
            return Ok(KnotDeletePassageResponse {
                success: false,
                links_stripped: 0,
                error: Some(format!(
                    "Passage '{}' not found in workspace",
                    params.passage_name
                )),
            });
        };

        let Some(text) = inner.open_documents.get(&file_uri).cloned() else {
            return Ok(KnotDeletePassageResponse {
                success: false,
                links_stripped: 0,
                error: Some(format!(
                    "File text not available for passage '{}' ({})",
                    params.passage_name, file_uri
                )),
            });
        };

        // ── Locate the passage block: header line → next `::` header ──
        let mut header_line: Option<u32> = None;
        let mut end_line: u32 = text.lines().count() as u32;
        let mut seen_header = false;
        for (i, line) in text.lines().enumerate() {
            if !line.starts_with("::") {
                continue;
            }
            if !seen_header {
                let name = helpers::parse_passage_name_from_header(&line[2..]);
                if name == params.passage_name {
                    header_line = Some(i as u32);
                    seen_header = true;
                }
            } else {
                end_line = i as u32;
                break;
            }
        }

        let Some(header_line) = header_line else {
            return Ok(KnotDeletePassageResponse {
                success: false,
                links_stripped: 0,
                error: Some(format!(
                    "Could not find header line for passage '{}' in file {}",
                    params.passage_name, file_uri
                )),
            });
        };

        let mut changes: HashMap<Url, Vec<LspTextEdit>> = HashMap::new();

        // Delete the whole block: [header start, next header start) —
        // this consumes the blank separator lines before the next
        // passage, leaving a clean boundary.
        changes
            .entry(file_uri.clone())
            .or_default()
            .push(LspTextEdit {
                range: lsp_types::Range {
                    start: lsp_types::Position {
                        line: header_line,
                        character: 0,
                    },
                    end: lsp_types::Position {
                        line: end_line,
                        character: 0,
                    },
                },
                new_text: String::new(),
            });

        // ── Optional link stripping (wikilinks only) ───────────────────
        let mut links_stripped: u32 = 0;
        if params.strip_links {
            for doc in inner.workspace.documents() {
                let Some(doc_text) = inner.open_documents.get(&doc.uri) else {
                    continue;
                };
                let mut doc_edits: Vec<LspTextEdit> = Vec::new();
                for passage in &doc.passages {
                    // Skip the passage being deleted (its links vanish
                    // with the block).
                    if passage.name == params.passage_name {
                        continue;
                    }
                    for link in &passage.links {
                        if link.target.trim() != params.passage_name {
                            continue;
                        }
                        let abs_span = passage.abs_range(&link.span);
                        // Only unwrap plain `[[...]]` wikilinks — the
                        // macro forms carry markup that blind span
                        // replacement would break.
                        let link_text = doc_text.get(abs_span.clone()).unwrap_or_default();
                        if !link_text.starts_with("[[") {
                            continue;
                        }
                        let replacement = link
                            .display_text
                            .clone()
                            .unwrap_or_else(|| link.target.clone());
                        doc_edits.push(LspTextEdit {
                            range: helpers::byte_range_to_lsp_range(doc_text, &abs_span),
                            new_text: replacement,
                        });
                        links_stripped += 1;
                    }
                }
                if !doc_edits.is_empty() {
                    changes
                        .entry(doc.uri.clone())
                        .or_default()
                        .extend(doc_edits);
                }
            }
        }

        drop(inner);

        let workspace_edit = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            tracing::error!("knot/deletePassage: failed to apply edit: {}", e);
            return Ok(KnotDeletePassageResponse {
                success: false,
                links_stripped: 0,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        tracing::info!(
            "knot/deletePassage: deleted '{}' ({} links stripped)",
            params.passage_name,
            links_stripped
        );

        Ok(KnotDeletePassageResponse {
            success: true,
            links_stripped,
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // Tier B — knot/renamePassage
    // -----------------------------------------------------------------------

    /// `knot/renamePassage` — rename a passage across the workspace
    /// through the same machinery as the editor's F2 rename (header +
    /// all link targets, cross-file), plus rewriting any manual
    /// `reachable` metadata declarations that name the old passage.
    pub async fn knot_rename_passage(
        &self,
        params: KnotRenamePassageParams,
    ) -> Result<KnotRenamePassageResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if !params.workspace_uri.is_empty() {
            let root = &inner.workspace.root_uri;
            if params.workspace_uri != root.to_string() {
                tracing::warn!(
                    "knot/renamePassage: workspace_uri '{}' doesn't match server root '{}' — using server root",
                    params.workspace_uri,
                    root
                );
            }
        }

        if let Err(e) = helpers::validate_passage_name(&params.new_name) {
            return Ok(KnotRenamePassageResponse {
                success: false,
                files_changed: 0,
                error: Some(e),
            });
        }
        if inner
            .workspace
            .find_passage_file_uri(&params.new_name)
            .is_some()
        {
            return Ok(KnotRenamePassageResponse {
                success: false,
                files_changed: 0,
                error: Some(format!(
                    "A passage named '{}' already exists in the workspace",
                    params.new_name
                )),
            });
        }

        let target = ReferenceTarget::Passage {
            name: params.name.clone(),
        };

        // Same failsafe as the LSP rename: never produce call-site edits
        // while the definition itself can't be resolved.
        if !crate::handlers::navigation::definition_confirmed(&target, &inner) {
            return Ok(KnotRenamePassageResponse {
                success: false,
                files_changed: 0,
                error: Some(format!("Passage '{}' not found in workspace", params.name)),
            });
        }

        // collect_rename_edits already includes the manual `reachable`
        // metadata rewrite (see navigation.rs).
        let changes =
            crate::handlers::navigation::collect_rename_edits(&target, &params.new_name, &inner);

        if changes.is_empty() {
            return Ok(KnotRenamePassageResponse {
                success: false,
                files_changed: 0,
                error: Some(format!(
                    "No editable sites found for passage '{}'",
                    params.name
                )),
            });
        }

        let files_changed = changes.len() as u32;

        drop(inner);

        let workspace_edit = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            tracing::error!("knot/renamePassage: failed to apply edit: {}", e);
            return Ok(KnotRenamePassageResponse {
                success: false,
                files_changed: 0,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        tracing::info!(
            "knot/renamePassage: renamed '{}' → '{}' across {} files",
            params.name,
            params.new_name,
            files_changed
        );

        Ok(KnotRenamePassageResponse {
            success: true,
            files_changed,
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // Tier C — knot/setStartPassage
    // -----------------------------------------------------------------------

    /// `knot/setStartPassage` — rewrite the `start` field of the
    /// StoryData passage's JSON body, surgically (preserving the body's
    /// formatting), and update the workspace's derived metadata so the
    /// graph re-roots immediately.
    pub async fn knot_set_start_passage(
        &self,
        params: KnotSetStartPassageParams,
    ) -> Result<KnotSetStartPassageResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if !params.workspace_uri.is_empty() {
            let root = &inner.workspace.root_uri;
            if params.workspace_uri != root.to_string() {
                tracing::warn!(
                    "knot/setStartPassage: workspace_uri '{}' doesn't match server root '{}' — using server root",
                    params.workspace_uri,
                    root
                );
            }
        }

        if inner.workspace.find_passage(&params.passage_name).is_none() {
            return Ok(KnotSetStartPassageResponse {
                success: false,
                error: Some(format!(
                    "Passage '{}' not found in workspace",
                    params.passage_name
                )),
            });
        }

        let Some((doc, _story_data)) = inner.workspace.find_passage("StoryData") else {
            return Ok(KnotSetStartPassageResponse {
                success: false,
                error: Some(
                    "No StoryData passage found in the workspace — add one with a `start` field first"
                        .to_string(),
                ),
            });
        };

        let Some(text) = inner.open_documents.get(&doc.uri).cloned() else {
            return Ok(KnotSetStartPassageResponse {
                success: false,
                error: Some(format!(
                    "File text not available for StoryData ({})",
                    doc.uri
                )),
            });
        };

        // ── Locate the StoryData body region (line range) ──────────────
        let mut body_start: Option<u32> = None;
        let mut body_end: u32 = text.lines().count() as u32;
        let mut in_story_data = false;
        for (i, line) in text.lines().enumerate() {
            if line.starts_with("::") {
                if in_story_data {
                    body_end = i as u32;
                    break;
                }
                let name = helpers::parse_passage_name_from_header(&line[2..]);
                if name == "StoryData" {
                    in_story_data = true;
                    body_start = Some(i as u32 + 1);
                }
            }
        }

        let Some(body_start) = body_start else {
            return Ok(KnotSetStartPassageResponse {
                success: false,
                error: Some("StoryData passage has no body".to_string()),
            });
        };

        let body_text: String = text
            .split('\n') // keeps \r for CRLF files — offsets must match the raw text
            .skip(body_start as usize)
            .take((body_end - body_start) as usize)
            .collect::<Vec<_>>()
            .join("\n");

        // Validate the body parses as JSON before touching it.
        if serde_json::from_str::<serde_json::Value>(body_text.trim()).is_err() {
            return Ok(KnotSetStartPassageResponse {
                success: false,
                error: Some("StoryData body is not valid JSON".to_string()),
            });
        }

        // ── Compute the surgical edit inside the body ──────────────────
        let edit = compute_storydata_start_edit(&body_text, &params.passage_name);

        let Some((rel_range, new_text)) = edit else {
            return Ok(KnotSetStartPassageResponse {
                success: false,
                error: Some("Could not locate the `start` field in StoryData".to_string()),
            });
        };

        // The body starts at the beginning of line `body_start`; convert
        // the body-relative byte range to a document LSP range by prefixing
        // the exact byte length of the preceding lines (split on '\n' so
        // CRLF line endings keep their '\r' bytes in the count).
        let body_offset: usize = text
            .split('\n')
            .take(body_start as usize)
            .map(|l| l.len() + 1)
            .sum();
        let abs_start = body_offset + rel_range.start;
        let abs_end = body_offset + rel_range.end;
        let range = helpers::byte_range_to_lsp_range(&text, &(abs_start..abs_end));

        let changes: HashMap<Url, Vec<LspTextEdit>> =
            HashMap::from([(doc.uri.clone(), vec![LspTextEdit { range, new_text }])]);

        drop(inner);

        let workspace_edit = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            tracing::error!("knot/setStartPassage: failed to apply edit: {}", e);
            return Ok(KnotSetStartPassageResponse {
                success: false,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        // ── Sync derived workspace state ───────────────────────────────
        // StoryData metadata is extracted by the indexing pipeline only
        // (apply_document_update deliberately doesn't re-extract it), so
        // the new start is recorded here. The Startup → Start upstream
        // bridge is rebuilt to point at the new start.
        {
            let mut inner = self.inner.write().await;
            if let Some(metadata) = inner.workspace.metadata.as_mut() {
                metadata.start_passage = params.passage_name.clone();
            }
            inner
                .workspace
                .graph
                .remove_edges_of_type(knot_core::graph::EdgeType::Upstream);
            inner.workspace.rebuild_upstream_edges();
        }

        tracing::info!(
            "knot/setStartPassage: start passage set to '{}'",
            params.passage_name
        );

        Ok(KnotSetStartPassageResponse {
            success: true,
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // knot/movePassages — atomic batch relocation (existing or new file)
    // -----------------------------------------------------------------------

    /// `knot/movePassages` — move 1..N passage blocks atomically into an
    /// existing `.twee`/`.tw` file or extract them into a brand-new file.
    pub async fn knot_move_passages(
        &self,
        params: KnotMovePassagesParams,
    ) -> Result<KnotMovePassagesResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if params.passage_names.is_empty() {
            return Ok(KnotMovePassagesResponse {
                success: false,
                moved_count: 0,
                skipped_count: 0,
                file: None,
                errors: vec!["No passages listed for move".to_string()],
            });
        }

        let Ok(target_uri) = params.target_file.parse::<Url>() else {
            return Ok(KnotMovePassagesResponse {
                success: false,
                moved_count: 0,
                skipped_count: 0,
                file: None,
                errors: vec![format!("Invalid target file URI: {}", params.target_file)],
            });
        };

        let (target_text, needs_create) = if let Some(t) =
            inner.open_documents.get(&target_uri).cloned()
        {
            (t, false)
        } else if let Ok(path) = target_uri.to_file_path()
            && path.exists()
            && let Ok(t) = std::fs::read_to_string(&path)
        {
            (t, false)
        } else if params.create_file.unwrap_or(false) {
            let root = inner.workspace.root_uri.to_file_path().ok();
            let target_path = target_uri.to_file_path().ok();
            let (Some(root), Some(target)) = (root, target_path) else {
                return Ok(KnotMovePassagesResponse {
                    success: false,
                    moved_count: 0,
                    skipped_count: 0,
                    file: None,
                    errors: vec!["Cannot create a file outside the workspace".to_string()],
                });
            };
            let ext_ok = target
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("twee") || e.eq_ignore_ascii_case("tw"));
            if !ext_ok {
                return Ok(KnotMovePassagesResponse {
                    success: false,
                    moved_count: 0,
                    skipped_count: 0,
                    file: None,
                    errors: vec!["New file must end in '.twee' or '.tw'".to_string()],
                });
            }
            if !target.starts_with(&root) {
                return Ok(KnotMovePassagesResponse {
                    success: false,
                    moved_count: 0,
                    skipped_count: 0,
                    file: None,
                    errors: vec!["New file must be inside the workspace root".to_string()],
                });
            }
            (String::new(), true)
        } else {
            return Ok(KnotMovePassagesResponse {
                success: false,
                moved_count: 0,
                skipped_count: 0,
                file: None,
                errors: vec![format!("Target file not found: {}", params.target_file)],
            });
        };

        // Read source file texts once per unique file.
        let mut text_cache: HashMap<Url, String> = HashMap::new();
        let mut deletions_by_file: HashMap<Url, Vec<(u32, u32)>> = HashMap::new();
        let mut extracted_blocks: Vec<String> = Vec::new();
        let mut seen_names: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut errors: Vec<String> = Vec::new();
        let mut skipped_count: u32 = 0;

        for name in &params.passage_names {
            if !seen_names.insert(name.clone()) {
                continue;
            }
            let Some(source_uri) = inner.workspace.find_passage_file_uri(name) else {
                errors.push(format!("Passage '{}' not found in workspace", name));
                continue;
            };
            if source_uri == target_uri {
                skipped_count += 1;
                continue;
            }
            if !text_cache.contains_key(&source_uri) {
                let text = if let Some(t) = inner.open_documents.get(&source_uri).cloned() {
                    Some(t)
                } else if let Ok(path) = source_uri.to_file_path()
                    && let Ok(t) = std::fs::read_to_string(&path)
                {
                    Some(t)
                } else {
                    None
                };
                if let Some(t) = text {
                    text_cache.insert(source_uri.clone(), t);
                } else {
                    errors.push(format!(
                        "File text not available for passage '{}' ({})",
                        name, source_uri
                    ));
                    continue;
                }
            }
            let src_text = &text_cache[&source_uri];
            let Some((header_line, end_line)) = find_passage_block_range(src_text, name) else {
                errors.push(format!(
                    "Could not find header line for passage '{}' in {}",
                    name, source_uri
                ));
                continue;
            };
            let block = extract_trimmed_block(src_text, header_line, end_line);
            extracted_blocks.push(block);
            deletions_by_file
                .entry(source_uri)
                .or_default()
                .push((header_line, end_line));
        }

        let moved_count = extracted_blocks.len() as u32;
        if moved_count == 0 {
            return Ok(KnotMovePassagesResponse {
                success: errors.is_empty(),
                moved_count: 0,
                skipped_count,
                file: Some(target_uri.to_string()),
                errors,
            });
        }

        let joined = extracted_blocks.join("\n\n");
        let target_line_count = target_text.lines().count() as u32;
        let (insert_line, new_text): (u32, String) = if target_text.trim().is_empty() {
            (0u32, format!("{}\n", joined))
        } else {
            (target_line_count, format!("\n{}\n", joined))
        };

        let mut changes: HashMap<Url, Vec<LspTextEdit>> = HashMap::new();
        for (src_uri, ranges) in deletions_by_file {
            let merged = merge_adjacent_deletions(ranges);
            let edits = merged
                .into_iter()
                .map(|(start, end)| LspTextEdit {
                    range: lsp_types::Range {
                        start: lsp_types::Position {
                            line: start,
                            character: 0,
                        },
                        end: lsp_types::Position {
                            line: end,
                            character: 0,
                        },
                    },
                    new_text: String::new(),
                })
                .collect();
            changes.insert(src_uri, edits);
        }

        let append_edit = LspTextEdit {
            range: lsp_types::Range {
                start: lsp_types::Position {
                    line: insert_line,
                    character: 0,
                },
                end: lsp_types::Position {
                    line: insert_line,
                    character: 0,
                },
            },
            new_text,
        };

        drop(inner);

        let workspace_edit = if needs_create {
            use lsp_types::{
                CreateFile, CreateFileOptions, DocumentChangeOperation, DocumentChanges,
                OptionalVersionedTextDocumentIdentifier, ResourceOp, TextDocumentEdit,
            };
            let mut ops = vec![DocumentChangeOperation::Op(ResourceOp::Create(
                CreateFile {
                    uri: target_uri.clone(),
                    options: Some(CreateFileOptions {
                        overwrite: Some(false),
                        ignore_if_exists: Some(true),
                    }),
                    annotation_id: None,
                },
            ))];
            ops.push(DocumentChangeOperation::Edit(TextDocumentEdit {
                text_document: OptionalVersionedTextDocumentIdentifier {
                    uri: target_uri.clone(),
                    version: None,
                },
                edits: vec![lsp_types::OneOf::Left(append_edit)],
            }));
            for (src_uri, edits) in changes {
                ops.push(DocumentChangeOperation::Edit(TextDocumentEdit {
                    text_document: OptionalVersionedTextDocumentIdentifier {
                        uri: src_uri,
                        version: None,
                    },
                    edits: edits.into_iter().map(lsp_types::OneOf::Left).collect(),
                }));
            }
            WorkspaceEdit {
                changes: None,
                document_changes: Some(DocumentChanges::Operations(ops)),
                change_annotations: None,
            }
        } else {
            changes
                .entry(target_uri.clone())
                .or_default()
                .push(append_edit);
            WorkspaceEdit {
                changes: Some(changes),
                document_changes: None,
                change_annotations: None,
            }
        };

        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            tracing::error!("knot/movePassages: failed to apply edit: {}", e);
            return Ok(KnotMovePassagesResponse {
                success: false,
                moved_count: 0,
                skipped_count,
                file: None,
                errors: vec![format!("Failed to apply workspace edit: {}", e)],
            });
        }

        tracing::info!(
            "knot/movePassages: moved {} passage(s) (skipped {}) to {}{}",
            moved_count,
            skipped_count,
            target_uri,
            if needs_create { " (new file)" } else { "" }
        );

        Ok(KnotMovePassagesResponse {
            success: errors.is_empty(),
            moved_count,
            skipped_count,
            file: Some(target_uri.to_string()),
            errors,
        })
    }

    // -----------------------------------------------------------------------
    // knot/duplicatePassage — clone header + body under a new name
    // -----------------------------------------------------------------------

    /// `knot/duplicatePassage` — duplicate a passage block into the same file
    /// (or `target_file`) with a new name and offset canvas position.
    pub async fn knot_duplicate_passage(
        &self,
        params: KnotDuplicatePassageParams,
    ) -> Result<KnotDuplicatePassageResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if let Err(e) = helpers::validate_passage_name(&params.new_name) {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(e),
            });
        }
        if inner
            .workspace
            .find_passage_file_uri(&params.new_name)
            .is_some()
        {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "A passage named '{}' already exists in the workspace",
                    params.new_name
                )),
            });
        }

        let Some((src_doc, src_passage)) = inner.workspace.find_passage(&params.source_name) else {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!("Passage '{}' not found", params.source_name)),
            });
        };
        let source_uri = src_doc.uri.clone();
        let default_pos = src_passage.position.map(|(x, y)| (x + 40.0, y + 40.0));

        let Some(source_text) = inner.open_documents.get(&source_uri).cloned() else {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!("File text not available for '{}'", source_uri)),
            });
        };
        let Some((header_line, end_line)) =
            find_passage_block_range(&source_text, &params.source_name)
        else {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!(
                    "Could not find header line for '{}'",
                    params.source_name
                )),
            });
        };

        let target_uri = match params.target_file.as_deref() {
            Some(raw) => match raw.parse::<Url>() {
                Ok(u) => u,
                Err(_) => {
                    return Ok(KnotDuplicatePassageResponse {
                        success: false,
                        file: None,
                        line: None,
                        error: Some(format!("Invalid target file URI: {}", raw)),
                    });
                }
            },
            None => source_uri.clone(),
        };

        let target_text = if target_uri == source_uri {
            source_text.clone()
        } else if let Some(t) = inner.open_documents.get(&target_uri).cloned() {
            t
        } else if let Ok(path) = target_uri.to_file_path()
            && path.exists()
            && let Ok(t) = std::fs::read_to_string(&path)
        {
            t
        } else {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!("Target file not found: {}", target_uri)),
            });
        };

        let block = extract_trimmed_block(&source_text, header_line, end_line);
        let mut lines: Vec<String> = block.lines().map(|l| l.to_string()).collect();
        if lines.is_empty() {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some("Source passage block is empty".to_string()),
            });
        }

        let mut new_header = match helpers::rewrite_header_name(&lines[0], &params.new_name) {
            Ok(h) => h,
            Err(e) => {
                return Ok(KnotDuplicatePassageResponse {
                    success: false,
                    file: None,
                    line: None,
                    error: Some(e),
                });
            }
        };
        let target_pos = params.position.as_ref().map(|p| (p.x, p.y)).or(default_pos);
        if let Some(pos) = target_pos {
            let edits = helpers::HeaderEdits {
                position: Some(pos),
                ..Default::default()
            };
            if let Ok(updated) = helpers::update_passage_header(&new_header, edits) {
                new_header = updated;
            }
        }
        lines[0] = new_header;
        let duplicated_text = lines.join("\n");

        let target_line_count = target_text.lines().count() as u32;
        let (insert_line, new_text, new_header_line) = if target_text.trim().is_empty() {
            (0u32, format!("{}\n", duplicated_text), 0u32)
        } else if target_text.ends_with('\n') {
            (
                target_line_count,
                format!("\n{}\n", duplicated_text),
                target_line_count + 1,
            )
        } else {
            (
                target_line_count,
                format!("\n{}\n", duplicated_text),
                target_line_count,
            )
        };

        let changes = HashMap::from([(
            target_uri.clone(),
            vec![LspTextEdit {
                range: lsp_types::Range {
                    start: lsp_types::Position {
                        line: insert_line,
                        character: 0,
                    },
                    end: lsp_types::Position {
                        line: insert_line,
                        character: 0,
                    },
                },
                new_text,
            }],
        )]);

        drop(inner);

        let workspace_edit = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            return Ok(KnotDuplicatePassageResponse {
                success: false,
                file: None,
                line: None,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        Ok(KnotDuplicatePassageResponse {
            success: true,
            file: Some(target_uri.to_string()),
            line: Some(new_header_line),
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // knot/sortFilePassages — reorder passage blocks within a single file
    // -----------------------------------------------------------------------

    /// `knot/sortFilePassages` — sort passage blocks inside a single
    /// `.twee`/`.tw` file by `"alpha"`, `"position"`, or `"group"`.
    pub async fn knot_sort_file_passages(
        &self,
        params: KnotSortFilePassagesParams,
    ) -> Result<KnotSortFilePassagesResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        let Ok(file_uri) = params.file_uri.parse::<Url>() else {
            return Ok(KnotSortFilePassagesResponse {
                success: false,
                passage_count: 0,
                error: Some(format!("Invalid file URI: {}", params.file_uri)),
            });
        };

        let raw_text = if let Some(t) = inner.open_documents.get(&file_uri).cloned() {
            t
        } else if let Ok(path) = file_uri.to_file_path()
            && let Ok(t) = std::fs::read_to_string(&path)
        {
            t
        } else {
            return Ok(KnotSortFilePassagesResponse {
                success: false,
                passage_count: 0,
                error: Some(format!("File text not available for '{}'", file_uri)),
            });
        };

        let mut meta_by_name: HashMap<String, SortPassageMeta> = HashMap::new();
        if let Some(doc) = inner.workspace.get_document(&file_uri) {
            for p in &doc.passages {
                meta_by_name.insert(
                    p.name.clone(),
                    SortPassageMeta {
                        is_special_or_meta: p.is_metadata() || p.is_special,
                        position: p.position,
                        group: p.group.clone(),
                    },
                );
            }
        }

        let pin_special = params.pin_special.unwrap_or(true);
        let (sorted_text, passage_count) =
            sort_twee_file_text(&raw_text, &meta_by_name, &params.mode, pin_special);

        if sorted_text == raw_text {
            return Ok(KnotSortFilePassagesResponse {
                success: true,
                passage_count,
                error: None,
            });
        }

        let full_range = helpers::byte_range_to_lsp_range(&raw_text, &(0..raw_text.len()));
        let changes = HashMap::from([(
            file_uri,
            vec![LspTextEdit {
                range: full_range,
                new_text: sorted_text,
            }],
        )]);

        drop(inner);

        let workspace_edit = WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        };
        if let Err(e) = self.client.apply_edit(workspace_edit).await {
            return Ok(KnotSortFilePassagesResponse {
                success: false,
                passage_count: 0,
                error: Some(format!("Failed to apply workspace edit: {}", e)),
            });
        }

        Ok(KnotSortFilePassagesResponse {
            success: true,
            passage_count,
            error: None,
        })
    }

    // -----------------------------------------------------------------------
    // knot/updateStorySettings — StoryTitle & StoryData editor
    // -----------------------------------------------------------------------

    /// `knot/updateStorySettings` — edit StoryTitle and StoryData fields
    /// (`start`, `format`, `format-version`, `ifid`, `tag-colors`).
    pub async fn knot_update_story_settings(
        &self,
        params: KnotUpdateStorySettingsParams,
    ) -> Result<KnotUpdateStorySettingsResponse, tower_lsp::jsonrpc::Error> {
        let inner = self.inner.write().await;

        if let Some(ref start) = params.start_passage
            && inner.workspace.find_passage(start).is_none()
        {
            return Ok(KnotUpdateStorySettingsResponse {
                success: false,
                error: Some(format!("Start passage '{}' not found in workspace", start)),
            });
        }

        let Some((sd_doc, _)) = inner.workspace.find_passage("StoryData") else {
            return Ok(KnotUpdateStorySettingsResponse {
                success: false,
                error: Some("No StoryData passage found in the workspace".to_string()),
            });
        };
        let sd_uri = sd_doc.uri.clone();
        let Some(sd_text) = inner.open_documents.get(&sd_uri).cloned() else {
            return Ok(KnotUpdateStorySettingsResponse {
                success: false,
                error: Some(format!(
                    "File text not available for StoryData ({})",
                    sd_uri
                )),
            });
        };

        let mut changes: HashMap<Url, Vec<LspTextEdit>> = HashMap::new();

        // Update StoryData JSON body if any StoryData field is present.
        let has_sd_change = params.start_passage.is_some()
            || params.format.is_some()
            || params.format_version.is_some()
            || params.ifid.is_some()
            || params.tag_colors.is_some();

        if has_sd_change {
            match compute_storydata_settings_edit(&sd_text, &params) {
                Ok((byte_range, new_body)) => {
                    let range = helpers::byte_range_to_lsp_range(&sd_text, &byte_range);
                    changes
                        .entry(sd_uri.clone())
                        .or_default()
                        .push(LspTextEdit {
                            range,
                            new_text: new_body,
                        });
                }
                Err(e) => {
                    return Ok(KnotUpdateStorySettingsResponse {
                        success: false,
                        error: Some(e),
                    });
                }
            }
        }

        // Update or create StoryTitle if requested.
        if let Some(ref title) = params.story_title {
            let trimmed_title = title.trim();
            if let Some((st_doc, _)) = inner.workspace.find_passage("StoryTitle") {
                let st_uri = st_doc.uri.clone();
                let st_text = if st_uri == sd_uri {
                    Some(sd_text.clone())
                } else {
                    inner.open_documents.get(&st_uri).cloned()
                };
                if let Some(text) = st_text
                    && let Some((h_line, end_line)) = find_passage_block_range(&text, "StoryTitle")
                {
                    let body_start = h_line + 1;
                    let edit = LspTextEdit {
                        range: lsp_types::Range {
                            start: lsp_types::Position {
                                line: body_start,
                                character: 0,
                            },
                            end: lsp_types::Position {
                                line: end_line,
                                character: 0,
                            },
                        },
                        new_text: format!("{}\n\n", trimmed_title),
                    };
                    changes.entry(st_uri).or_default().push(edit);
                }
            } else {
                // Prepend a new StoryTitle block at the top of StoryData's file.
                changes
                    .entry(sd_uri.clone())
                    .or_default()
                    .push(LspTextEdit {
                        range: lsp_types::Range {
                            start: lsp_types::Position {
                                line: 0,
                                character: 0,
                            },
                            end: lsp_types::Position {
                                line: 0,
                                character: 0,
                            },
                        },
                        new_text: format!(":: StoryTitle\n{}\n\n", trimmed_title),
                    });
            }
        }

        for edits in changes.values_mut() {
            edits.sort_by_key(|e| (e.range.start.line, e.range.start.character));
        }

        drop(inner);

        if !changes.is_empty() {
            let workspace_edit = WorkspaceEdit {
                changes: Some(changes),
                document_changes: None,
                change_annotations: None,
            };
            if let Err(e) = self.client.apply_edit(workspace_edit).await {
                return Ok(KnotUpdateStorySettingsResponse {
                    success: false,
                    error: Some(format!("Failed to apply workspace edit: {}", e)),
                });
            }
        }

        // Sync derived workspace metadata when start_passage or format changes.
        if params.start_passage.is_some()
            || params.format.is_some()
            || params.format_version.is_some()
            || params.ifid.is_some()
        {
            let mut inner = self.inner.write().await;
            if let Some(metadata) = inner.workspace.metadata.as_mut() {
                if let Some(ref start) = params.start_passage {
                    metadata.start_passage = start.clone();
                }
                if let Some(ref fmt) = params.format
                    && let Ok(parsed_fmt) = fmt.parse::<knot_core::passage::StoryFormat>()
                {
                    metadata.format = parsed_fmt;
                }
                if let Some(ref ver) = params.format_version {
                    metadata.format_version = Some(ver.clone());
                }
                if let Some(ref ifid) = params.ifid {
                    metadata.ifid = Some(ifid.clone());
                }
            }
            if params.start_passage.is_some() {
                inner
                    .workspace
                    .graph
                    .remove_edges_of_type(knot_core::graph::EdgeType::Upstream);
                inner.workspace.rebuild_upstream_edges();
            }
        }

        Ok(KnotUpdateStorySettingsResponse {
            success: true,
            error: None,
        })
    }
}

// ---------------------------------------------------------------------------
// Pure helpers for passage blocks, sorting, and StoryData settings
// ---------------------------------------------------------------------------

/// Find the `[header_line, end_line)` line range of the first passage matching `name`.
fn find_passage_block_range(text: &str, name: &str) -> Option<(u32, u32)> {
    let mut header_line: Option<u32> = None;
    let mut end_line: u32 = text.lines().count() as u32;
    let mut seen = false;
    for (i, line) in text.lines().enumerate() {
        if !line.starts_with("::") {
            continue;
        }
        if !seen {
            if helpers::parse_passage_name_from_header(&line[2..]) == name {
                header_line = Some(i as u32);
                seen = true;
            }
        } else {
            end_line = i as u32;
            break;
        }
    }
    header_line.map(|h| (h, end_line))
}

/// Extract a passage block with trailing blank separator lines stripped.
fn extract_trimmed_block(text: &str, header_line: u32, end_line: u32) -> String {
    let mut lines: Vec<&str> = text
        .lines()
        .skip(header_line as usize)
        .take((end_line - header_line) as usize)
        .collect();
    while lines.len() > 1 && lines.last().is_some_and(|l| l.trim().is_empty()) {
        lines.pop();
    }
    lines.join("\n")
}

/// Sort and coalesce adjacent/overlapping `[start, end)` line deletion ranges.
fn merge_adjacent_deletions(mut ranges: Vec<(u32, u32)>) -> Vec<(u32, u32)> {
    if ranges.is_empty() {
        return ranges;
    }
    ranges.sort_by_key(|&(s, e)| (s, e));
    let mut out: Vec<(u32, u32)> = vec![ranges[0]];
    for (s, e) in ranges.into_iter().skip(1) {
        let last = out.last_mut().unwrap();
        if s <= last.1 {
            last.1 = last.1.max(e);
        } else {
            out.push((s, e));
        }
    }
    out
}

#[derive(Clone, Default)]
struct SortPassageMeta {
    is_special_or_meta: bool,
    position: Option<(f64, f64)>,
    group: Option<String>,
}

struct SortBlock {
    name: String,
    body: String,
    rank: u8,
    position: Option<(f64, f64)>,
    group_key: String,
}

/// Sort passages inside a `.twee` file while preserving preamble and line endings.
fn sort_twee_file_text(
    raw_text: &str,
    meta_by_name: &HashMap<String, SortPassageMeta>,
    mode: &str,
    pin_special: bool,
) -> (String, u32) {
    let eol = if raw_text.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let trailing_newline = raw_text.ends_with('\n');

    let mut preamble: Vec<&str> = Vec::new();
    let mut blocks: Vec<(String, Vec<&str>)> = Vec::new();
    let mut current: Option<(String, Vec<&str>)> = None;

    for line in raw_text.lines() {
        if line.starts_with("::") {
            if let Some(prev) = current.take() {
                blocks.push(prev);
            }
            let name = helpers::parse_passage_name_from_header(&line[2..]);
            current = Some((name, vec![line]));
        } else if let Some((_, ref mut lines)) = current {
            lines.push(line);
        } else {
            preamble.push(line);
        }
    }
    if let Some(last) = current.take() {
        blocks.push(last);
    }

    let passage_count = blocks.len() as u32;
    if passage_count <= 1 {
        return (raw_text.to_string(), passage_count);
    }

    let mut trimmed_blocks: Vec<SortBlock> = blocks
        .into_iter()
        .map(|(name, mut lines)| {
            while lines.len() > 1 && lines.last().is_some_and(|l| l.trim().is_empty()) {
                lines.pop();
            }
            let meta = meta_by_name.get(&name).cloned().unwrap_or_default();
            let rank = if pin_special {
                if name == "StoryTitle" {
                    0
                } else if name == "StoryData" {
                    1
                } else if meta.is_special_or_meta {
                    2
                } else {
                    3
                }
            } else {
                3
            };
            let group_key = meta.group.unwrap_or_default().to_lowercase();
            SortBlock {
                name,
                body: lines.join(eol),
                rank,
                position: meta.position,
                group_key,
            }
        })
        .collect();

    trimmed_blocks.sort_by(|a, b| {
        a.rank.cmp(&b.rank).then_with(|| match mode {
            "position" => {
                let pa = a.position.unwrap_or((f64::MAX, f64::MAX));
                let pb = b.position.unwrap_or((f64::MAX, f64::MAX));
                pa.1.total_cmp(&pb.1)
                    .then_with(|| pa.0.total_cmp(&pb.0))
                    .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            }
            "group" => {
                let ga = if a.group_key.is_empty() { 1 } else { 0 };
                let gb = if b.group_key.is_empty() { 1 } else { 0 };
                ga.cmp(&gb)
                    .then_with(|| a.group_key.cmp(&b.group_key))
                    .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            }
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        })
    });

    while preamble.last().is_some_and(|l| l.trim().is_empty()) {
        preamble.pop();
    }

    let mut out = String::new();
    if !preamble.is_empty() {
        out.push_str(&preamble.join(eol));
        out.push_str(eol);
        out.push_str(eol);
    }
    let sep = format!("{eol}{eol}");
    out.push_str(
        &trimmed_blocks
            .into_iter()
            .map(|b| b.body)
            .collect::<Vec<_>>()
            .join(&sep),
    );
    if trailing_newline {
        out.push_str(eol);
    }
    (out, passage_count)
}

/// Compute the byte range and replacement JSON body for updating StoryData.
fn compute_storydata_settings_edit(
    text: &str,
    params: &KnotUpdateStorySettingsParams,
) -> Result<(std::ops::Range<usize>, String), String> {
    let (header_line, end_line) = find_passage_block_range(text, "StoryData")
        .ok_or_else(|| "StoryData header not found".to_string())?;
    let body_start_line = header_line + 1;

    let lines: Vec<&str> = text.split('\n').collect();
    let body_start_byte: usize = lines
        .iter()
        .take(body_start_line as usize)
        .map(|l| l.len() + 1)
        .sum();
    let body_end_byte: usize = lines
        .iter()
        .take(end_line as usize)
        .map(|l| l.len() + 1)
        .sum::<usize>()
        .min(text.len());

    let raw_body = text.get(body_start_byte..body_end_byte).unwrap_or_default();
    let mut json_val: serde_json::Value = serde_json::from_str(raw_body.trim())
        .map_err(|e| format!("StoryData body is not valid JSON: {}", e))?;

    let obj = json_val
        .as_object_mut()
        .ok_or_else(|| "StoryData JSON must be an object".to_string())?;

    if let Some(ref start) = params.start_passage {
        obj.insert(
            "start".to_string(),
            serde_json::Value::String(start.clone()),
        );
    }
    if let Some(ref format) = params.format {
        obj.insert(
            "format".to_string(),
            serde_json::Value::String(format.clone()),
        );
    }
    if let Some(ref ver) = params.format_version {
        obj.insert(
            "format-version".to_string(),
            serde_json::Value::String(ver.clone()),
        );
    }
    if let Some(ref ifid) = params.ifid {
        obj.insert("ifid".to_string(), serde_json::Value::String(ifid.clone()));
    }
    if let Some(ref tc) = params.tag_colors {
        if tc.is_empty() {
            obj.remove("tag-colors");
        } else {
            let mut sorted: Vec<(&String, &String)> = tc.iter().collect();
            sorted.sort_by_key(|(k, _)| k.as_str());
            let mut map = serde_json::Map::new();
            for (k, v) in sorted {
                if !v.trim().is_empty() {
                    map.insert(k.clone(), serde_json::Value::String(v.clone()));
                }
            }
            if map.is_empty() {
                obj.remove("tag-colors");
            } else {
                obj.insert("tag-colors".to_string(), serde_json::Value::Object(map));
            }
        }
    }

    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let pretty = serde_json::to_string_pretty(&json_val)
        .map_err(|e| format!("Failed to serialize StoryData JSON: {}", e))?;
    let formatted = if eol == "\r\n" {
        pretty.replace('\n', "\r\n")
    } else {
        pretty
    };
    let trailing = if end_line < text.lines().count() as u32 {
        format!("{eol}{eol}")
    } else {
        eol.to_string()
    };

    Ok((
        body_start_byte..body_end_byte,
        format!("{formatted}{trailing}"),
    ))
}

/// Compute the surgical text edit that writes `"start": "<name>"` into a
/// StoryData JSON body.
///
/// Returns `(body-relative byte range, replacement text)`:
/// - When a `"start"` key exists, only its **string value** is replaced,
///   preserving all surrounding formatting.
/// - When the key is absent, `"start": "<name>",` is inserted directly
///   after the opening `{` (with a newline + matched indentation for
///   pretty-printed bodies).
///
/// Returns `None` when the value exists but isn't a string (the
/// surgical scanner can't safely rewrite other shapes).
fn compute_storydata_start_edit(
    body: &str,
    name: &str,
) -> Option<(std::ops::Range<usize>, String)> {
    let quoted = serde_json::to_string(name).unwrap_or_else(|_| format!("\"{}\"", name));

    // Find the `"start"` key: a quoted "start" followed by optional
    // whitespace and a colon.
    let bytes = body.as_bytes();
    let mut search_from = 0usize;
    while let Some(rel) = body[search_from..].find("\"start\"") {
        let key_at = search_from + rel;
        // Ensure this is a standalone key (not part of a longer name like
        // "start-extra" — the next char after the closing quote must be
        // whitespace or ':').
        let mut after = key_at + "\"start\"".len();
        while after < bytes.len()
            && (bytes[after] == b' '
                || bytes[after] == b'\t'
                || bytes[after] == b'\n'
                || bytes[after] == b'\r')
        {
            after += 1;
        }
        if after < bytes.len() && bytes[after] == b':' {
            // Value starts after the colon.
            let mut value_at = after + 1;
            while value_at < bytes.len() && (bytes[value_at] == b' ' || bytes[value_at] == b'\t') {
                value_at += 1;
            }
            if value_at < bytes.len() && bytes[value_at] == b'"' {
                // Find the closing quote (JSON strings in StoryData don't
                // contain escapes in practice, but handle \" anyway).
                let mut close = value_at + 1;
                while close < bytes.len() {
                    if bytes[close] == b'\\' {
                        close += 2;
                        continue;
                    }
                    if bytes[close] == b'"' {
                        break;
                    }
                    close += 1;
                }
                if close < bytes.len() {
                    return Some((value_at..close + 1, quoted));
                }
            }
            // Non-string value — not safe to rewrite surgically.
            return None;
        }
        search_from = key_at + "\"start\"".len();
    }

    // No `"start"` key — insert one right after the opening `{`.
    let brace = body.find('{')?;
    let after_brace = brace + 1;

    // Multi-line pretty JSON: insert on its own line with the indentation
    // of the first content line. Single-line: insert inline.
    let rest = &body[after_brace..];
    let multiline = rest.starts_with('\n') || rest.starts_with("\r\n");
    if multiline {
        // Indentation of the first non-blank content line (skipping the
        // empty segment before the leading newline).
        let first_content = rest.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
        let indent_len = first_content.len() - first_content.trim_start().len();
        let indent = &first_content[..indent_len];
        Some((
            after_brace..after_brace,
            format!("\n{}\"start\": {},", indent, quoted),
        ))
    } else {
        Some((after_brace..after_brace, format!("\"start\": {}, ", quoted)))
    }
}

#[cfg(test)]
mod tests {
    use super::compute_storydata_start_edit;

    #[test]
    fn replaces_existing_string_value_only() {
        let body =
            "{\n  \"ifid\": \"ABC\",\n  \"start\": \"Start\",\n  \"format\": \"SugarCube\"\n}\n";
        let (range, text) =
            compute_storydata_start_edit(body, "Prologue").expect("edit should compute");
        assert_eq!(text, "\"Prologue\"");
        assert_eq!(&body[range.clone()], "\"Start\"");
    }

    #[test]
    fn inserts_into_pretty_body_without_start() {
        let body = "{\n    \"ifid\": \"ABC\",\n    \"format\": \"SugarCube\"\n}\n";
        let (range, text) =
            compute_storydata_start_edit(body, "Prologue").expect("edit should compute");
        // Inserted right after `{`, on its own line with matched indent.
        assert_eq!(text, "\n    \"start\": \"Prologue\",");
        assert!(range.is_empty(), "insert ranges are empty");
        let result = format!("{}{}{}", &body[..range.start], text, &body[range.end..]);
        assert!(result.contains("\"start\": \"Prologue\","), "{}", result);
        assert!(result.contains("\"ifid\": \"ABC\","), "{}", result);
    }

    #[test]
    fn inserts_into_single_line_body() {
        let body = "{\"ifid\":\"ABC\"}";
        let (range, text) =
            compute_storydata_start_edit(body, "Prologue").expect("edit should compute");
        assert_eq!(text, "\"start\": \"Prologue\", ");
        let result = format!("{}{}{}", &body[..range.start], text, &body[range.end..]);
        assert_eq!(result, "{\"start\": \"Prologue\", \"ifid\":\"ABC\"}");
    }

    #[test]
    fn ignores_longer_keys_named_start_something() {
        let body = "{\n  \"start-extra\": \"nope\",\n  \"start\": \"Start\"\n}\n";
        let (range, text) =
            compute_storydata_start_edit(body, "Prologue").expect("edit should compute");
        assert_eq!(text, "\"Prologue\"");
        assert_eq!(&body[range.clone()], "\"Start\"");
    }

    #[test]
    fn rejects_non_string_value() {
        let body = "{\"start\": 42}";
        assert!(compute_storydata_start_edit(body, "X").is_none());
    }

    #[test]
    fn merges_adjacent_deletion_ranges() {
        let merged = super::merge_adjacent_deletions(vec![(10, 15), (0, 5), (5, 10), (20, 25)]);
        assert_eq!(merged, vec![(0, 15), (20, 25)]);
    }

    #[test]
    fn sorts_twee_file_alpha_and_pins_metadata() {
        let raw = ":: Zebra\nZ body\n\n:: Alpha\nA body\n\n:: StoryData\n{\"ifid\":\"X\"}\n\n:: StoryTitle\nMy Game\n";
        let meta = std::collections::HashMap::new();
        let (sorted, count) = super::sort_twee_file_text(raw, &meta, "alpha", true);
        assert_eq!(count, 4);
        assert!(sorted.starts_with(":: StoryTitle\nMy Game\n\n:: StoryData\n"));
        let alpha_pos = sorted.find(":: Alpha").unwrap();
        let zebra_pos = sorted.find(":: Zebra").unwrap();
        assert!(alpha_pos < zebra_pos);
    }

    #[test]
    fn sorts_twee_file_by_position_and_preserves_crlf() {
        let raw = ":: Bottom\r\nb\r\n\r\n:: Top\r\nt\r\n";
        let meta = std::collections::HashMap::from([
            (
                "Bottom".to_string(),
                super::SortPassageMeta {
                    position: Some((100.0, 200.0)),
                    ..Default::default()
                },
            ),
            (
                "Top".to_string(),
                super::SortPassageMeta {
                    position: Some((100.0, 20.0)),
                    ..Default::default()
                },
            ),
        ]);
        let (sorted, count) = super::sort_twee_file_text(raw, &meta, "position", true);
        assert_eq!(count, 2);
        assert_eq!(sorted, ":: Top\r\nt\r\n\r\n:: Bottom\r\nb\r\n");
    }

    #[test]
    fn updates_storydata_settings_and_preserves_unknown_keys() {
        let text = ":: StoryData\n{\n  \"ifid\": \"OLD\",\n  \"format\": \"SugarCube\",\n  \"custom-key\": 123\n}\n\n:: Start\nHi\n";
        let params = crate::lsp_ext::KnotUpdateStorySettingsParams {
            workspace_uri: String::new(),
            story_title: None,
            start_passage: Some("Intro".to_string()),
            format: None,
            format_version: Some("2.37.3".to_string()),
            ifid: None,
            tag_colors: Some(std::collections::HashMap::from([(
                "combat".to_string(),
                "#c62828".to_string(),
            )])),
        };
        let (range, replacement) =
            super::compute_storydata_settings_edit(text, &params).expect("should succeed");
        let parsed: serde_json::Value =
            serde_json::from_str(replacement.trim()).expect("valid JSON");
        assert_eq!(parsed["ifid"], "OLD");
        assert_eq!(parsed["custom-key"], 123);
        assert_eq!(parsed["start"], "Intro");
        assert_eq!(parsed["format-version"], "2.37.3");
        assert_eq!(parsed["tag-colors"]["combat"], "#c62828");
        assert!(range.start < range.end);
    }
}
