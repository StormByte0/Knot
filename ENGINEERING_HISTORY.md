# Knot — Engineering History & Design Rationale

This document preserves the architectural history, performance postmortems, upstream compatibility pins, and iterative refactoring rationales previously scattered as inline `plan.md`, `Fix N`, `Round M`, and `Phase X` session-log comments across the Rust workspace (`knot-core`, `knot-formats`, `knot-server`).

Keeping this chronicle here ensures zero institutional knowledge is lost while allowing source files to carry concise invariant documentation.

---

## 1. Document Synchronization & Keystroke Pipeline (`knot-server/src/handlers/sync.rs`)

### 1.1 Gen-1 Push-Mode `DebounceTimer` Postmortem (`a680738`) & Pull-Mode Refresh
- **What failed**: An early `DebounceTimer` delayed the entire `didChange` pipeline—including synchronous state mutation—causing severe "token coloring fumbling" during fast typing because VS Code's pull-mode `semanticTokens/full` requests read stale pre-edit offsets while client-side token delta shifting had already moved ahead.
- **Core Rule**: **Never delay or drop Phase 1** (the synchronous edit classification, incremental/full re-parse, offset fix-up, and graph surgery). Only coalesce *client-facing push work* (full-workspace diagnostic analysis and `publishDiagnostics`).
- **Immediate vs. Debounced Semantic Token Refresh**:
  - `WithinPassage` incremental edits preserve overall passage count and header boundaries; a 150 ms debounced `workspace/semanticTokens/refresh` (`schedule_semantic_token_refresh`) suffices because VS Code's built-in client delta logic tracks intra-passage typing smoothly.
  - Structural/full re-parses (`BoundaryCrossing`, `IncrementalFallback`, `WholeDocument`—e.g. typing `::NewPassage` character-by-character) alter passage boundaries and passage-relative offsets in ways client delta shifting cannot predict; these trigger an **immediate** `send_semantic_token_refresh_now()` with zero debounce.

### 1.2 Single-Flight Diagnostics Worker (`Fix 2` & `R2-1C`)
- **Problem**: Prior to `Fix 2`, every keystroke ran Phase 2 (full-workspace graph & variable-flow analysis, ~19 ms on a 500-passage fixture, ~79% of per-keystroke CPU) and Phase 3 (`publishDiagnostics`) synchronously, 100% redundantly during typing bursts.
- **Design**:
  - `did_change` pings a `tokio::sync::watch` channel (`(Url, u64)`) after Phase 1 drops the write lock. Because `watch` is latest-wins by construction, stale-overwrite races are structurally impossible.
  - `run_diagnostics_worker` wakes on the first ping, waits for a `quiet_slice` (50 ms) trailing-edge pause while enforcing a hard `max_lag` cap (500 ms, guaranteeing ~2 updates/sec during continuous typing), runs `did_change_phase2` under a read lock wrapped in `catch_unwind`, filters out URIs closed mid-cycle, and publishes lock-free.
  - **Delta Publishing (`R2-1C`)**: Full-workspace analysis produces diagnostic vectors for every file in the project, even when only the active buffer changed. The worker retains a local `last_published: HashMap<Url, (Option<i32>, Vec<Diagnostic>)>` and skips `publishDiagnostics` for URIs whose `(version, diagnostics)` tuple is unchanged since the last cycle.

### 1.3 Hot-Path De-Cloning & Zero-Copy Invariants (`Fix 3, R1–R6` & `did_open` Move Fixes)
- **`R1` (Arithmetic Byte/Line Deltas)**: `classify_edit` borrows pre-edit `Workspace` and `open_documents` state before mutation. `apply_document_changes` computes `(byte_delta, line_delta)` directly from the applied byte ranges (`len(inserted) - len(replaced)` and newline-count delta) rather than cloning a full pre-edit `String` copy for diffing.
- **`R2` (End-of-Phase Text Cache Move)**: `text` remains borrowed across `did_change_phase1` parse dispatch and is **moved** (not cloned) into `inner.open_documents` right before releasing the write lock.
- **`R3` & `R4` (Single Pre-Edit `Document` Snapshot on Incremental Path)**: Only `WithinPassage` clones `Document` (`doc_before`), passing it by value into `did_change_incremental` to splice the single re-parsed `Passage` and steal the already-mutated `Rope` (`O(log N)` clone vs. `Rope::from_str` rebuild). Its returned `ParseResult.passages` is left empty because callers merge only `diagnostic_groups` and `token_groups`.
- **`R5` & `did_open` Move Semantics**: Full-reparse paths move `parse_result.diagnostic_groups`, `parse_result.token_groups`, and `rebuild_graph` outputs directly into `ServerStateInner` caches instead of cloning.
- **`R6` (Single-Change Fast Path)**: Single-range `didChange` events borrow `open_documents[uri]` directly for UTF-16 → byte-offset conversion without allocating an evolving intermediate `String`.

### 1.4 Synchronization Edge-Case Fixes (`P0-3`, `Bug #2`, `Bug #4`)
- **`P0-3` (Missing-Snapshot Incremental Guard)**: If a file opened during initial indexing receives an incremental (`range: Some(_)`) `didChange` before a `DocumentSnapshot` exists, `.text` is only a typed fragment—never replace `open_documents` with it. Recovery re-reads from disk or retains the cached text until a full sync/save heals the snapshot.
- **`Bug #2` (Live `StoryData` Format/Version/Start Re-Index)**: `check_storydata_format_change` inspects post-edit `StoryData` JSON before Phase 1 exits; if `format`, `format-version`, or `start` changed (and JSON is valid, ignoring mid-edit syntax errors), `did_change` drops the write lock and triggers `knot_reindex_workspace` so all files re-parse under the new plugin/version. IFID-only edits update metadata in place.
- **`Bug #4` (Out-of-Workspace File Isolation & Indexing Deferral)**:
  - During initial `index_workspace`, `did_open` records `open_documents` and defers parsing so files never flash sparse `TwineCore` tokens before `StoryData` resolves the project format.
  - Files opened outside `workspace.root_uri` are parsed into `format_diagnostics` and `semantic_tokens` for single-file IDE features, but excluded from `Workspace` and `PassageGraph` so external reference `.twee` files never inject phantom passages or false duplicate-name diagnostics.

---

## 2. SugarCube `ver_3` Unified AST Pipeline (`knot-formats/src/sugarcube/`)

### 2.1 Why `ver_3` Replaced Regex Scanning
- Early iterations (~2,500 lines across `vars/`, `links/`, `validation/`, `macro_scan/`, `comments/`, `passage_tree/`) ran independent regex passes that frequently disagreed on nested macro quotes, HTML attributes, comments, and raw blocks.
- `ver_3` unified everything into a single 3-phase pipeline ([parse_pipeline.rs](file:///d:/codeWS/projects/Knot/crates/formats/src/sugarcube/parse_pipeline.rs)):
  1. **Phase 1 — Structural Parse & Zoning**: Recursive-descent parser (`parser/`) produces a body-relative `PassageAst`, followed by `zoning::build_from_ast` (`ZoneMap`) classifying prose, macro args, macro bodies, HTML tags/attributes, raw script/CSS regions, and error leaves.
  2. **Phase 2 — Oxc JS Annotation**: `js_annotate::annotate_js` preprocesses SugarCube expressions (`$var` → `State_variables_var`, keyword operators `to`/`is`/`eq`/`def`/`ndef` → JS) and runs a single `knot_core::oxc::parse_and_visit` pass, attaching `JsAnalysis` (variable reads/writes, `Macro.add`, `Template.add`, function defs/calls, literals, operators, namespaces, comments, and syntax diagnostics) directly onto AST nodes (or `PassageAst::script_js_analysis` for `[script]` passages, replacing an older synthetic `__script_passage__` node hack).
  3. **Phase 3 — Unified Registry & Token/Diagnostic Emission**: `registry_populate` updates `VariableTree`, `CustomMacroRegistry`, functions, and templates in define-before-use priority order (`[script]` → `[widget]` → named specials → normal passages → stylesheets/StoryData), after which `passages.sort_by_key(|p| p.passage_offset)` restores on-disk source order for LSP symbol/folding consumers.

### 2.2 Module Family Contract (`R2-6A`)
- Splitting the original SugarCube monolith into `parser/`, `macros/`, `registries/`, `graph/`, `js/`, `css/`, and `lsp/` introduced explicit family boundaries:
  - `sugarcube/mod.rs` owns format semantics and `FormatPlugin` dispatch, remaining free of LSP wire types.
  - Cross-family calls route through re-exports in `sugarcube/mod.rs` or each sub-family's `mod.rs`; intra-family helpers stay private or `pub(super)`.

### 2.3 Upstream SugarCube `parserlib.js` Compatibility Pins (`parser/core.rs`)
- **Inline Style (`@@...@@`, Phase 1.1 & 1.4)**: Removed a non-upstream single-`@` form that collided with email addresses and CSS `@media` rules. Verified against upstream SugarCube `parserlib.js` that an unterminated `@@` opener consumes to EOF rather than backtracking into prose.
- **Format Nesting Cap (Phase 1.3)**: Recursive wikification inside formatting delimiters (`''`, `//`, `__`, `==`, `~~`, `^^`, `@@`) and HTML tag bodies is bounded by `MAX_FORMAT_DEPTH` so pathological unclosed markup degrades gracefully to plain text instead of stack-overflowing.
- **Block Markup Overhaul (`AD-4`, `AD-5`, `AD-10`, `AD-12`)**: Added first-class `AstNode` and `SemanticTokenType` representations (appended after index 21 to preserve existing semantic token legend indices) for TiddlyWiki/SugarCube headings (`!`), horizontal rules (`----`), list markers (`*`/`#`), line/block quotes (`>` / `<<<`), tables (`|`), verbatim blocks (`"""`), and `{{{...}}}` / `<pre><code>` / `<code>` code spans.
- **HTML Stratum & Evaluation Directives (Phase 2.2–2.5)**: Implemented upstream `htmlTag` parsing supporting SugarCube `@attr` evaluation directives (e.g. `<div @class="$cls">`), raw-text `<script>`/`<style>`/`<nowiki>` bodies, `StoryInterface` HTML-with-macros token serving (fixing incremental edit flickering in shell files), and embedded HTML/CSS diagnostic relaying (`embedded_diags.rs`).

### 2.4 Versioned Union Macro Catalog (`macros/catalog.rs`)
- Built from SugarCube v2 documentation History sections, upgrade guides (2.8.0–2.37.0), release notes (2.31.0–2.37.3), and 2.37.3 `Macro.add` engine source.
- Stores the union of all 73 SugarCube 2.x macros across eras (`added_in`, `deprecated_in`, `removed_in`, ascending `MacroDescriptor` slices). Structural parsing uses version-blind lookup so removed macros (`<<click>>`, `<<display>>`, `<<remember>>`, `<<forget>>`, `<<setplaylist>>`, `<<stopallaudio>>`) still pair syntactically while `macros_at(version)` / `macro_status_at(name, version)` gate completions, hover, and version-specific diagnostics.

---

## 3. Core Parsing Services (`knot-core/src/{oxc,css,html}`)

### 3.1 Oxc 0.150 Upgrade & Resilient Chunked JS Recovery (`oxc/parser.rs`, `js_annotate.rs`)
- **Single-Parse Visitor API**: Replaced an older `JsParseOutput::with_program` API (which re-parsed JS snippets twice) with `parse_and_visit`, running the AST visitor inline before resetting the arena.
- **Oxc Fatal-Error Behavior (verified on 0.134 & 0.150)**: Common live-authoring syntax errors (`var x = ;`, unclosed `{`, unterminated string literal) set `result.fatal_error = true` and yield an empty `Program` AST.
- **Resilient Salvage (Phase 3.2)**: When whole-region module parsing hits `fatal_error`, `analyze_module_resilient` splits the JS into top-level statement chunks (`split_js_statements`), parses healthy chunks independently with Oxc, and falls back to `lex_js_fallback` on broken chunks (capping region diagnostics at 10) so syntax highlighting and unaffected `Macro.add` / `$var` definitions survive live typing errors.

### 3.2 CSS Service (`css/parser.rs`, Phase 6)
- Wraps `oxc-css-parser` (`=0.0.18`, isolated behind `knot-core::css` types so `0.0.x` upstream AST churn never leaks into `knot-formats` or `knot-server`), merging AST tokens with collected comments, relaying recoverable syntax errors, and running unknown-property / unknown-pseudo-class lints, with `tokenize_css_fallback` on hard parse failure.

---

## 4. Codebase Shrinking & Performance Optimization Pass (2026)

1. **Release Binary & Dependency Slimming**: Added `[profile.release]` (`lto = "thin"`, `codegen-units = 1`, `strip = "symbols"`, retaining `panic = "unwind"` so `std::panic::catch_unwind` plugin fault isolation remains intact), slimmed `tokio` features from `["full"]` to actual used subsystems, and removed the redundant `logos` proc-macro crate by unifying all 5 format passage splitters into single-pass `knot_formats::header::split_passages` (also fixing an `O(P²)` inner scan in Snowman and an off-by-1 newline offset in Harlowe).
2. **Thread-Local Oxc Arena Reuse & Zero-Copy Source Wrapping**: `knot_core::oxc` now reuses a thread-local `oxc_allocator::Allocator` via `ResetGuard` (`Allocator::reset()`) across inline macro JS snippets and borrows `Module`/`StatementList` sources via `Cow::Borrowed` instead of allocating per call.
3. **Eliminated Per-Passage Macro-Set Rebuilds**: `sugarcube::parse_pipeline` and `js_annotate` now check builtin macros in `O(1)` via static `MACRO_INDEX` (`macros::find_macro`) and cache `custom_names` across passages, eliminating `170 × N` builtin `String` heap allocations per file parse.
4. **Const-Evaluated Catalog Compaction**: Compacted `sugarcube/macros/catalog.rs` from 3,167 lines to ~550 lines using `const fn` constructors and 25 shared `MacroArgDef` tables with 100% identical static output.
5. **Single-Pass Story Map Graph Export**: Replaced 10 temporary `HashMap<String, _>` tables and intermediate `GraphNodeExport` materialization in `knot/graph` with `PassageGraph::export_topology_and_loops`, `EdgeType::as_str()`, and a single borrowed `HashMap<&str, &Passage>` lookup.
