# Knot — Architecture

This document describes how Knot is structured, what each component does, and
how the pieces fit together. It is written for developers and curious users
who want to understand the system under the hood. For historical refactoring
postmortems, synchronization invariants (`Fix 2`/`Fix 3`), and upstream
SugarCube parser compatibility pins, see [ENGINEERING_HISTORY.md](ENGINEERING_HISTORY.md).

---

## Overview

Knot is a language server and VS Code extension for Twine/Twee interactive
fiction projects. The project is modeled as a directed graph of passages
connected by links, which enables structural analysis (broken links,
unreachable passages, dead ends) that file-by-file tooling cannot provide.
Game loop detection is planned but not yet implemented — it requires
conditional-edge tracking that the current graph model does not support.

The project is split into two main parts:

1. **Rust language server** (`crates/`) — a high-performance LSP server
   that parses twee files, builds the workspace graph, runs analysis, and
   handles all language features. Written in Rust for low latency and
   memory safety.

2. **VS Code extension** (`extensions/vscode/`) — the client that owns
   the UI: status bar, commands, webview panels (Story Map, Debug View,
   Profile View, Variable Tracking), build orchestration, and the Watch
   toggle. Communicates with the server over LSP.

The extension never parses twee files directly. Every language feature
goes through the server via standard LSP requests and a small set of
custom `knot/*` requests.

---

## Rust Workspace

The server is organized as a Cargo workspace with three crates:

```
crates/
├── core/       — workspace model, graph, analysis, document editing
├── formats/    — format plugins (SugarCube, Harlowe, Chapbook, Snowman)
└── server/     — LSP server, request handlers, client communication
```

### `knot-core`

The foundation. Defines the format-agnostic data model that all format
plugins produce and all analysis runs against:

- **`Workspace`** — owns all documents, the passage graph, configuration
  (`.vscode/knot.json`), and resolved story metadata (format, version,
  IFID from StoryData). This is the central state that everything else
  reads from.
- **`Document`** — a single parsed `.twee` file. Contains passages,
  their tags, links, variable operations, and a `Rope`-backed text
  buffer for incremental editing.
- **`Passage`** — a single passage with its header, body blocks
  (text, macros, expressions, headings), links, variable operations,
  and classification (special, metadata, normal).
- **`Block`** — the content within a passage body: plain text, macro
  invocations, inline expressions, headings, or incomplete/malformed
  segments.
- **`Graph`** — a `petgraph` directed graph where nodes are passages
  and edges are links. Supports incremental surgery (add/remove
  passages and links without rebuilding the whole graph), reachability
  analysis (for dead-end and unreachable detection), and SCC
  computation (Tarjan's algorithm). Reachability is multi-rooted: it
  runs from the start passage (from StoryData) plus every passage
  marked `reachable` in its header metadata — manual entry points
  for navigation that is opaque to static analysis (links aliased
  through variables), so dynamic stories don't get false
  "unreachable" diagnostics. The flag is tool-level state in the
  per-passage metadata block (the engine never sees it), not a story
  tag. (The `reachable` flag and header metadata on the `Passage`
  model are unreleased — present on `main`, not yet in a Marketplace
  release.) Note: SCC (game-loop) data is computed server-side and
  exported with `knot/graph`, but the extension STRIPS it from the
  webview payload unless `knot.storyMap.gameLoops` is enabled
  (default OFF) — the flow-analysis algorithm isn't yet solid enough
  to confidently show loops. The flag is the resurrection point once
  the analysis is hardened.
- **`Analysis`** — runs the diagnostic passes over the workspace:
  broken links, unreachable passages, uninitialized variables, unused
  variables, redundant writes, duplicate passage names, empty passages,
  dead-end passages, invalid passage names, complex passages (too many
  outgoing links), large passages (exceeds word count threshold).
- **`Editing`** — incremental document update logic. Applies text
  changes to the `Rope` and figures out which passages were affected,
  so only those need re-parsing.

### `knot-formats`

The format plugin system. Each Twine story format (SugarCube, Harlowe,
Chapbook, Snowman) has its own parser that produces the format-agnostic
`Document`/`Passage`/`Block` types defined in `knot-core`.

- **`FormatPlugin` trait** — defines the contract every format must
  implement: parsing, semantic token generation, special passage
  classification, macro catalog access, completion providers, hover
  providers.
- **`FormatRegistry`** — routes requests to the right plugin based on
  the workspace's detected format (from StoryData).
- **SugarCube** (`crates/formats/src/sugarcube/`) — the most complete
  plugin. Uses a recursive descent parser backed by `oxc` (a
  JavaScript parser) for the `<<script>>` and `<<set>>` bodies. Has a
  **versioned union macro catalog** (73 entries covering every macro
  that ever existed in SugarCube 2.x, each with `added_in` /
  `deprecated_in` / `removed_in` lifecycle data and per-era
  descriptors — see the "Story Format Versioning" section of
  ROADMAP.md), 19 special-passage definitions, CSS parsing and
  linting, and a full JS annotation pipeline that tracks variable
  reads/writes across SugarCube macros. The hover surface also covers
  23 globals, 20 functions, and 15 methods.
- **Harlowe, Chapbook, Snowman** — placeholder/skeleton implementations
  only. The `FormatPlugin` trait is implemented but the parsers have not
  been completed to production quality. Link extraction and Story Map
  visualization are not yet functional for these formats. Build pipeline
  works (it delegates to Tweego, which is format-agnostic). Bringing
  these to SugarCube parity is planned — see ROADMAP.md.

The key architectural principle is **format ownership**: each plugin
owns its syntax, its special passages, its macros, and its semantic
tokens. The server never hardcodes SugarCube syntax — it asks the
plugin.

### `knot-server`

The LSP server built on `tower-lsp` + `tokio`. Handles all client
communication and delegates to `knot-core` and `knot-formats` for the
actual work.

- **`state.rs`** — `ServerState`, the server's mutable state. Holds
  the `Workspace`, the `FormatRegistry`, the language client handle,
  and the extension's global storage path.
- **`handlers/`** — LSP request handlers, organized by concern:
  - `sync.rs` — `did_open`, `did_change`, `did_close`, file watching,
    workspace indexing.
  - `completion.rs`, `hover.rs`, `navigation.rs` (definition/
    references/highlight), `call_hierarchy.rs`, `semantic.rs`,
    `structure.rs` (symbols/folding/lenses) — standard LSP features.
  - `code_actions.rs`, `editing.rs` (formatting/renames),
    `variables.rs` (variable flow) — editing-time features.
  - `build.rs` — the `knot/build` and `knot/play` custom requests.
    Resolves the tweego binary, story formats directory, source
    directory, output filename, and runs tweego.
  - `graph.rs` — the `knot/graph` export for the Story Map.
  - `formats.rs` — story format listing/download (`knot/formats/*`).
  - `profile.rs`, `passage_diagnostics.rs`, `macros.rs`,
    `workspace.rs`, `lifecycle.rs` — the remaining custom requests
    and server lifecycle.
- **`lsp_ext.rs`** — definitions for all custom `knot/*` request and
  notification types.
- **`helpers/`** — shared utilities: compiler resolution (`which`/
  `where`), story formats directory discovery, indexing logic, URI
  conversion.

#### Protocol note: `version: null` on diagnostics (R2-9A)

`publishDiagnostics` optionally carries the document's LSP version. Knot
stamps the version **only for documents the editor has opened** (via
`didOpen`/`didChange`); files that were only indexed or discovered by the
file watcher are published with `version: null`. Two observable
consequences, both intentional:

1. A client that tracks versions sees a `null` → versioned transition
   for a file the first time the user opens it in the editor. The `null`
   publications are valid snapshots; they simply predate any editor
   buffer.
2. Versioned publications always carry the version of the edit that
   produced them (single-flight worker, Fix 2), so ordering by version is
   sound *within* an opened file's stream.

Clients that ignore `version` (the majority) are unaffected. If a client
needs an unambiguous "current state" marker for never-opened files, the
`knot/graph` request is the authoritative snapshot instead.

---

## VS Code Extension

The client side, written in TypeScript. Owns all UI and orchestrates
the server.

```
extensions/vscode/src/
├── extension.ts           — activation, wiring, lifecycle
├── binaryResolution.ts    — find the knot-server binary for the platform
├── commands.ts            — all knot.* command registrations
├── statusBarItems.ts      — [Story Map] [Build] [Watch] [Play] [⚙]
├── watchState.ts          — singleton: background save watcher state
├── taskProvider.ts        — "Build Story" task for VS Code's task system
├── storyMapProvider.ts    — Story Map webview (graph visualization)
├── debugViewProvider.ts   — Passage Diagnostics sidebar view
├── profileViewProvider.ts — Project Info sidebar view
├── variableFlowProvider.ts— Variable Tracking sidebar view
├── notifications.ts       — custom LSP notification handlers
├── decorations.ts         — editor decorations (gutter badges, broken-link underlines)
├── languageStatus.ts      — Language Status API indicator
├── navigation.ts          — cross-panel navigation coordination
├── crashRecovery.ts       — automatic server restart on crash
├── types.ts               — shared TypeScript types + LSP client
└── utils.ts               — build request params, managed path helpers
```

### Build Pipeline

The build flow is the most complex orchestration in the extension:

1. **Source**: the workspace root is the source directory. Users put
   all game files (`.twee`, `.js`, `.css`, assets) directly in the
   workspace. Story formats live separately in the extension-managed
   folder — this keeps the workspace purely game files and prevents
   `format.js` from being bundled as a passage.

2. **Tweego resolution**: `knot.build.tweegoPath` setting →
   `.vscode/knot.json` → PATH lookup → managed download.

3. **Story formats resolution**: `knot.build.storyformatsPath` setting
   → versioned managed cache (`<globalStorage>/storyformats/<id>@<ver>/`)
   → error with download hint.

4. **Output filename**: derived from the `StoryTitle` passage
   (sanitized), falling back to `index.html`. This matches Twine GUI
   behavior.

5. **Tweego invocation**: the server assembles args (`--start` if
   needed, `-l` for stats, `-o` for output, merged flags from settings
   + `.vscode/knot.json`, source path) and runs tweego with `cwd` set
   to the workspace root. `TWEEGO_PATH` env var is set when story
   formats are in the managed cache or a user-configured path.

6. **Output streaming**: tweego's stdout/stderr is streamed to the
   extension's "Knot Build" output channel via `knot/buildOutput`
   notifications. The stats line (`Passages: N | Words: N`) is parsed
   and re-emitted as `Knot: Build stats — N passages, N words`.

### Status Bar Cluster

Five items on the left side of the status bar:

- **Story Map** — opens the graph visualization webview
- **Build** — one-shot build
- **Watch** — toggle background auto-rebuild on save
  (`$(eye)` / `$(eye-closed)`)
- **Play** — open compiled HTML in the default browser. If
  Watch is ON, opens the existing HTML; if OFF, builds first.
- **⚙** — extension settings

Keybindings: **none are shipped.** Four shortcuts (F5=Play, F6=Build,
Ctrl+Shift+M=Story Map, Shift+F5=Play from Passage) were declared early
in development but removed before the 2.0.0 release because they
clashed with VS Code defaults and other extensions. The status bar
buttons and Command Palette are the reliable entry points; users can
bind their own shortcuts via VS Code's Keyboard Shortcuts editor.

The Watch toggle runs a `vscode.workspace.onDidSaveTextDocument`
watcher for `.tw`/`.twee`/`.js`/`.css`/`.html` files. On each save it
sends a `knot/build` request and logs the result to the build output
channel. The watcher state is session-scoped (not persisted across
reloads).

### Webview Panels

The extension registers an activity-bar container ("Knot IDE") with
three sidebar webview views, plus one editor-area webview panel:

- **Story Map** (editor panel) — an interactive directed graph of all
  passages, rendered with `@xyflow/react` + `dagre` for layout. Nodes
  are passages, edges are links, and every edge type is visually
  distinct: `[[navigation]]` (slate), `<<goto>>` jumps (dashed
  violet — `EdgeType::Jump`), includes (sky), lifecycle chains
  (dashed slate), manual `reachable` links (dotted gold), and broken
  links (dashed red pointing at ghost nodes).

  Interactions (context menu + keyboard driven — the old toolbar is
  gone): single click navigates the editor to the passage (works for
  closed files, at the correct line); Shift/Ctrl-click builds
  multi-selections; marquee select; `Ctrl+A`; arrow-key nudge (Shift
  = 10×); snap-to-grid toggle; `F`/`1` zoom-to-fit, `+`/`-`/`0`
  keyboard zoom and a bottom-left zoom widget with Twine-style
  presets; double-click empty canvas creates a passage; `G` groups
  the selection. Metadata (tags, color, group, size, manual link) is
  edited in the Inspector (single + bulk via `knot/bulkUpdateMetadata`).

  **Broken links** render as dashed-red ghost nodes (placeholder
  targets exported by `knot/graph` with `is_placeholder: true`);
  clicking a ghost opens the create-passage flow prefilled with the
  missing name, and creating it heals the edge (the server restores
  the pre-broken edge type).

  **Groups** are interactive containers: dragging a group's title bar
  moves every member as a unit (one batched position write); the box
  grows/shrinks live as members move; double-clicking the title
  renames the group (bulk metadata update on all members); dropping a
  passage inside a box assigns membership; dragging it out (12 px
  grace) removes it; the context menu dissolves.

  **Create-passage** asks for the target file (every workspace
  .twee/.tw with passage counts, plus a "New file…" option that
  creates the file atomically with the passage via `CreateFile` +
  `Edit` document changes).

  A minimizable **file navigator** rail on the left lists the game
  source files Tweego compiles (.twee/.tw sources, .js scripts, .css
  styles) with passage counts; clicking opens the file, and the file
  owning the current selection is highlighted.

  Dead-end passages get a yellow badge; unreachable passages are
  grouped separately (manual entry points render with a green ring +
  corner marker; unreleased).
- **Passage Diagnostics** (sidebar view) — shows detailed info about
  the passage under the cursor: links, variables, macros, complexity
  metrics.
- **Project Info** (sidebar view) — workspace-level stats: passage
  count, word count, format, IFID, story format version.
- **Variable Tracking** (sidebar view) — shows variable flow across
  passages: where each variable is set, read, and how it propagates.

---

## Format Detection

The workspace's story format is detected from the `StoryData`
passage's `format` field. When the server parses a `StoryData`
passage, it extracts the format name (e.g. "SugarCube"), version
(e.g. "2.37.0"), IFID, and start passage. This metadata is stored in
`Workspace.metadata` and drives:

- Which `FormatPlugin` handles parsing and language features
- Which story format the build pipeline downloads into the managed
  cache (if missing)
- The versioned managed cache path: `<globalStorage>/storyformats/sugarcube-2@2.37.0/`

If no `StoryData` passage exists, the server defaults to SugarCube
and notifies the client via `knot/formatDetected`. The extension may
prompt the user to initialize a project.

---

## Configuration

Knot reads configuration from two sources, merged at build time:

1. **VS Code Settings** (`knot.*` settings) — the primary user-facing
   configuration. Visible in the Settings UI, organized into sections:
   Build, Diagnostics, Indexing, Story Map, Status & Paths, Advanced.

2. **`.vscode/knot.json`** — project-local configuration, checked into
   the repo. Supports `compiler_path`, `storyformats_path`, `build`
   (source_dir, output_dir, flags), `diagnostics` (severity overrides),
   `ignore` (glob patterns), `max_files`, `format` (override),
   `special_passages` (user-defined).

VS Code settings take priority over `.vscode/knot.json` for the same
field. Some fields (like `build.flags`) are merged — both sets apply.

---

## Build Output

When tweego runs, the server streams output to the extension's
"Knot Build" output channel. The server prepends diagnostic lines
showing the resolution decisions:

```
Knot: Tweego binary: /home/user/.vscode/extensions/knot/.../tweego
Knot: Compiling source from: /home/user/project
Knot: Story formats: using managed cache at .../sugarcube-2@2.37.0
Knot: Story formats search path = .../sugarcube-2@2.37.0
<tweego stdout>
Knot: Build stats — 42 passages, 12345 words
```

This makes it easy to debug build failures — every resolution step
is visible.

---

## Platform Support

The release pipeline bundles pre-compiled `knot-server` binaries for
four platforms: **win32-x64, darwin-arm64, linux-x64, and
linux-arm64**. (A fifth target, darwin-x64, was dropped after 2.0.0 —
Intel Macs install the extension without the Rust server and fall
back to TextMate grammar highlighting.) Tweego is downloaded on first
build into the extension's global storage, so users do not need to
install it manually.

Path handling is cross-platform: the server uses `PathBuf` for all
path manipulation, `cfg!(windows)` for platform-specific behavior
(like the `.exe` suffix), and `to_file_path()`/`to_string_lossy()`
for URI conversion. The `force_relative` helper strips Windows drive
prefixes and leading separators so settings like `sourceDir` work
consistently across platforms.
