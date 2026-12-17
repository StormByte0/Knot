//! Server state management.
//!
//! The server state holds all mutable workspace data behind an async RwLock
//! so that LSP handlers can concurrently read or exclusively write the state.

use knot_core::Workspace;
use knot_formats::format_meta::InstalledFormat;
use knot_formats::plugin::{
    FormatRegistry, PassageDiagnosticGroup, PassageTokenGroup, SourceTextProvider,
};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::sync::{Mutex, Notify, RwLock, watch};
use tower_lsp::Client;
use url::Url;

// ---------------------------------------------------------------------------
// SourceTextProvider — newtype wrapper for knot_formats' trait
// ---------------------------------------------------------------------------

/// Newtype wrapper that borrows the server's `open_documents` cache so we can
/// implement `SourceTextProvider` (defined in `knot-formats`) for it.
///
/// We cannot implement a foreign trait for a foreign type (`HashMap<Url, String>`),
/// so we wrap a reference in a local newtype. The wrapper is cheap — it only
/// stores a reference and is created on the stack at each call site that needs
/// to pass the document cache as a `&dyn SourceTextProvider`.
pub struct DocumentCache<'a>(pub &'a HashMap<Url, String>);

impl<'a> SourceTextProvider for DocumentCache<'a> {
    fn get_source_text(&self, file_uri: &str) -> Option<&str> {
        if let Ok(uri) = Url::parse(file_uri) {
            self.0.get(&uri).map(|s| s.as_str())
        } else {
            None
        }
    }
}

// ---------------------------------------------------------------------------
// Inner mutable state
// ---------------------------------------------------------------------------

/// The mutable portion of the server state, protected by an async RwLock.
pub struct ServerStateInner {
    /// The workspace (single Twine project).
    pub workspace: Workspace,
    /// The format plugin registry.
    pub format_registry: FormatRegistry,
    /// URIs of documents currently open in the VS Code editor.
    /// This tracks ONLY files with an active text editor — used to determine
    /// whether a file change on disk should be ignored (did_change handles it)
    /// or re-read from disk. This is intentionally separate from `open_documents`
    /// which acts as a general text cache for ALL known files.
    pub editor_open_docs: HashSet<Url>,
    /// Cache of document text for ALL known files (URI → current text).
    /// This includes both editor-open files and files read from disk during
    /// workspace indexing. Used for position lookups, hover text, diagnostics, etc.
    pub open_documents: HashMap<Url, String>,
    /// Per-document format plugin diagnostics (URI → passage name → diagnostics).
    ///
    /// Keyed by passage name (not a Vec) so that incremental single-passage
    /// re-parse (M2) can replace just one passage's diagnostic group without
    /// touching the others — and so that a per-passage panic (M2's
    /// `replace_passage_with_error` path) can scope the error without
    /// invalidating other passages' cached diagnostics.
    ///
    /// These are separate from graph diagnostics because they are produced
    /// by the format parser during parsing, not by graph analysis.
    pub format_diagnostics: HashMap<Url, HashMap<String, PassageDiagnosticGroup>>,
    /// Per-document version tracking (URI → LSP version number).
    /// The LSP version is monotonically increasing and comes from the client.
    /// This is stored separately from `Document.version` because re-parsing
    /// a document (via `parse_with_format_plugin`) creates a new `Document`
    /// that resets the version. Keeping the version here preserves it across
    /// re-parses so that `did_change` can always use the authoritative client
    /// version.
    pub doc_versions: HashMap<Url, i32>,
    /// Semantic token cache (URI → passage-relative token groups).
    ///
    /// Tokens are stored at parse time so that `semantic_tokens_full` never
    /// needs to re-parse. This is critical for avoiding deadlock when
    /// FormatPluginMut (Phase 4) requires the write lock for parsing — if
    /// `semantic_tokens_full` had to parse, it would need the write lock
    /// while already holding the read lock.
    ///
    /// Each `PassageTokenGroup` contains tokens with passage-relative byte
    /// offsets (0 = the `::` prefix of the passage header). The
    /// `passage_offset` field stores the document-absolute position of the
    /// passage head, enabling conversion to document-absolute positions at
    /// the LSP boundary. This design supports incremental passage updates —
    /// when a single passage is edited, only that passage's group needs to
    /// be regenerated.
    ///
    /// Tokens are NOT removed on `did_close` — preserving them is important
    /// for the format-switch cascade (Phase 3), where didClose+didOpen pairs
    /// can temporarily remove documents from the cache. Stale tokens are
    /// better than no tokens because VS Code will re-request after a refresh.
    pub semantic_tokens: HashMap<Url, HashMap<String, PassageTokenGroup>>,

    /// Catalog of installed story formats, indexed from the resolved
    /// storyformats directory (see `build::resolve_storyformats_dir`).
    ///
    /// This is rebuilt whenever the user changes `knot.build.storyformatsPath`
    /// or invokes `knot/formats/refresh`. The catalog is the source of
    /// truth for "is the format referenced by StoryData actually installed?"
    /// diagnostics and for the `Knot: Configure Story Formats` UI.
    pub installed_formats: Vec<InstalledFormat>,

    /// Path to the VS Code extension's global storage directory.
    ///
    /// Passed from the extension via `initialize` initialization options.
    /// Used as the root for the extension-managed toolchain:
    ///   `<global_storage>/tweego/tweego[.exe]` — managed tweego binary
    ///   `<global_storage>/storyformats/<id>@<ver>/<id>/` — versioned format cache
    ///
    /// When `None`, the server falls back to legacy discovery (config paths,
    /// PATH lookup, project-local storyformats).
    pub global_storage_path: Option<std::path::PathBuf>,
}

// ---------------------------------------------------------------------------
// Server state
// ---------------------------------------------------------------------------

/// Thread-safe server state.
///
/// The `Client` handle is stored outside the lock because it is `Send + Sync`
/// and does not require interior mutability. All other mutable state lives
/// inside `inner`, protected by a `tokio::sync::RwLock` wrapped in `Arc`
/// so that the `initialized` handler can clone it into a spawned task.
pub struct ServerState {
    /// The LSP client handle for sending notifications.
    pub client: Client,
    /// Mutable inner state behind an async read-write lock.
    /// Wrapped in `Arc` so that `tokio::spawn` can clone it into `'static`
    /// tasks (e.g., the indexing task spawned in `initialized`).
    pub inner: Arc<RwLock<ServerStateInner>>,
    /// Shutdown guard — set to `true` when `shutdown()` is called so that
    /// in-flight handlers can short-circuit instead of writing to a destroyed
    /// transport stream.  Reset to `false` on `initialize()`.
    pub shutting_down: AtomicBool,
    /// Notification primitive for the `knot/clientReady` handshake.
    ///
    /// The `initialized` handler spawns an indexing task that waits on this
    /// `Notify` before starting workspace indexing. The extension sends
    /// `knot/clientReady` after all notification handlers are registered,
    /// preventing the race where `formatDetected` arrives before handlers
    /// are ready.
    pub client_ready: Arc<Notify>,
    /// Flag for debouncing `workspace/semanticTokens/refresh` requests.
    ///
    /// The `compare_exchange` on this flag ensures only ONE debounce timer
    /// is active at a time. Subsequent calls within 150ms are coalesced.
    /// This prevents the O(N²) token request flood during format switch
    /// cascades.
    pub semantic_refresh_pending: Arc<AtomicBool>,
    /// Fix 2: latest-wins channel pinging the single-flight diagnostics
    /// worker. The value is `(trigger URI, monotonic stamp)`;
    /// `send_modify` always bumps the stamp, so `watch` never deduplicates
    /// consecutive pings for the same URI.
    pub diagnostics_tx: watch::Sender<(Url, u64)>,
    /// The worker's receiver, taken (once) by `initialize` when it spawns
    /// [`crate::handlers::sync::run_diagnostics_worker`]. Stored on the
    /// state because the service constructor (`LspService::build`) owns
    /// the `ServerState` before `KnotServer::run` can see it; the LSP
    /// lifecycle guarantees `initialize` completes before any `didChange`
    /// is routed, so taking it there cannot lose a ping.
    pub diagnostics_rx: Mutex<Option<watch::Receiver<(Url, u64)>>>,
    /// Wave-0 latency instrumentation (round 2): fixed-bucket histograms
    /// for the Phase-1 write-lock wait and the worker cycle duration.
    /// Lives OUTSIDE the inner RwLock — recording lock waits must not
    /// itself take the lock. `Arc` so the worker task can record cycle
    /// durations through a clone of the handle.
    pub perf: std::sync::Arc<crate::handlers::helpers::perf::PerfStats>,
}

impl ServerState {
    /// Create a new server state from a tower-lsp client handle.
    pub fn new(client: Client) -> Self {
        let placeholder_uri = Url::parse("file:///").unwrap_or_else(|e| {
            tracing::error!("Failed to parse placeholder URI 'file:///': {e}");
            // This should never happen — "file:///" is a valid URL. If it does
            // somehow fail (e.g., URL crate regression), construct one from
            // components instead of panicking.
            Url::from_file_path("/").unwrap_or_else(|_| {
                // Absolute last resort: use a data URI that will never match
                // a real workspace file. This prevents a panic at server startup.
                Url::parse("data:,").expect("data:, is always a valid URL")
            })
        });
        let workspace = Workspace::new(placeholder_uri.clone());
        let (diagnostics_tx, diagnostics_rx) = watch::channel((placeholder_uri, 0u64));

        Self {
            client,
            inner: Arc::new(RwLock::new(ServerStateInner {
                workspace,
                format_registry: FormatRegistry::with_defaults(),
                editor_open_docs: HashSet::new(),
                open_documents: HashMap::new(),
                format_diagnostics: HashMap::new(),
                doc_versions: HashMap::new(),
                semantic_tokens: HashMap::new(),
                installed_formats: Vec::new(),
                global_storage_path: None,
            })),
            shutting_down: AtomicBool::new(false),
            client_ready: Arc::new(Notify::new()),
            semantic_refresh_pending: Arc::new(AtomicBool::new(false)),
            diagnostics_tx,
            diagnostics_rx: Mutex::new(Some(diagnostics_rx)),
            perf: std::sync::Arc::new(crate::handlers::helpers::perf::PerfStats::default()),
        }
    }

    /// Ping the single-flight diagnostics worker (Fix 2).
    ///
    /// Called by `did_change` after Phase 1 completes and the write lock
    /// is dropped. Never blocks and never drops data: `send_modify` is
    /// synchronous and latest-wins — the worker observes only the newest
    /// `(URI, stamp)` pair.
    pub fn ping_diagnostics_worker(&self, uri: &Url) {
        self.diagnostics_tx.send_modify(|(pinged, stamp)| {
            *pinged = uri.clone();
            *stamp += 1;
        });
    }

    /// Schedule a debounced `workspace/semanticTokens/refresh` request.
    ///
    /// Uses `compare_exchange` to ensure only ONE debounce timer is active
    /// at a time. Subsequent calls within 150ms are coalesced. This
    /// prevents the O(N²) token request flood during format switch cascades.
    pub async fn schedule_semantic_token_refresh(&self) {
        if self
            .semantic_refresh_pending
            .compare_exchange(false, true, Ordering::Relaxed, Ordering::Relaxed)
            .is_err()
        {
            return; // refresh already pending
        }

        let pending = self.semantic_refresh_pending.clone();
        let client = self.client.clone();

        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(150)).await;
            pending.store(false, Ordering::Relaxed);
            use crate::lsp_ext::WorkspaceSemanticTokensRefreshRequest;
            let _ = client
                .send_request::<WorkspaceSemanticTokensRefreshRequest>(())
                .await;
        });
    }

    /// Send a `workspace/semanticTokens/refresh` request IMMEDIATELY,
    /// bypassing the 150ms debounce.
    ///
    /// Used by `did_change` when the edit triggered a FULL re-parse
    /// (BoundaryCrossing, IncrementalFallback, WholeDocument). In these
    /// cases, the token structure has fundamentally changed (new passages
    /// created, passages renamed/deleted, passage-relative offsets
    /// shifted), and VS Code's built-in delta logic cannot handle the
    /// change — it would show stale tokens at wrong positions until the
    /// refresh arrives.
    ///
    /// Sending immediately ensures the client sees the new token
    /// structure as soon as the server's cache is updated, eliminating
    /// the "token coloring fumbling" during char-by-char typing of new
    /// passage headers.
    ///
    /// Cancels any pending debounced refresh (set the flag to false
    /// first) to avoid a redundant second refresh 150ms later.
    pub async fn send_semantic_token_refresh_now(&self) {
        // Cancel any pending debounced refresh — we're sending now, so
        // the debounce timer's later send would be redundant.
        self.semantic_refresh_pending
            .store(false, Ordering::Relaxed);

        let client = self.client.clone();
        use crate::lsp_ext::WorkspaceSemanticTokensRefreshRequest;
        let _ = client
            .send_request::<WorkspaceSemanticTokensRefreshRequest>(())
            .await;
    }
}

impl ServerStateInner {
    /// Push the workspace's story format version into the active format
    /// plugin's versioned catalog.
    ///
    /// Must be called whenever StoryData metadata is discovered or updated
    /// (initial indexing, StoryData edits) so that version-filtered features
    /// (macro completions, hover, signature help, lifecycle diagnostics)
    /// track the story's pinned `format-version`. Idempotent: skips the
    /// write when the plugin already holds the same version.
    pub fn sync_story_version(&self) {
        let version = self
            .workspace
            .metadata
            .as_ref()
            .and_then(|m| m.format_version.as_deref())
            .and_then(knot_formats::types::FormatVersion::parse);
        let format = self.workspace.resolve_format();
        if let Some(plugin) = self.format_registry.get(&format)
            && plugin.story_version() != version
        {
            plugin.set_story_version(version);
            tracing::debug!(?version, "story format version synced to plugin");
        }
    }
}
