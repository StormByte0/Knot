# Contributing to Knot

Thanks for your interest. The short version: open a PR, keep it scoped,
and let CI do its job.

## Ground rules

- **Toolchain**: build and test on the pinned toolchain in
  `rust-toolchain.toml` (bumped deliberately in its own PR, announced by
  the weekly canary). Do not commit `rustfmt.toml` overrides.
- **Gates** (CI): `cargo fmt --check`, `cargo clippy -D warnings`,
  `cargo test --workspace`, `cargo audit` + `cargo machete` (advisory),
  eslint + tsc + vitest + webview build for the extension, and the
  `#[allow(dead_code)]` allowlist gate.
- **Commits**: one logical change per commit; the message explains *why*.

## Process rules worth writing down

1. **New helpers land wired, or land deleted** (R2-8C). Code that is
   written "for later" and shielded with `#[allow(dead_code)]` or an
   unused dependency is how this codebase grew three generations of
   orphaned position-finders and a dead debounce timer. If the feature
   isn't consumed in the same change, leave it out; `cargo-udeps`
   (weekly canary) and `cargo-machete` (CI) watch the dependency side,
   and `scripts/check_dead_code_allows.sh` watches the allow side.
2. **Family contracts** (R2-6A): the god-file splits left `hover/` and
   `sugarcube/` with a `pub(super)` internal API. Cross-family calls go
   through the family's `mod.rs` re-exports — reaching sideways into a
   sibling file regrows the coupling the split removed. Each family's
   `mod.rs` header documents its contract.
3. **Delivery zips** (E0761): overlays cannot encode deletions. Any
   drop that removes files ships with `DELETIONS.txt` + `apply.sh` /
   `apply.ps1`, and its verification procedure runs the *overlay* path,
   not just the patch path.
4. **Performance claims** need a number. Wave-0 instrumentation
   (Phase-1 lock-wait and worker-cycle histograms, logged periodically
   at `info`) exists so future performance work is data-driven.

## Rust specifics

- Tests live next to the code (`#[cfg(test)]` modules, or sibling
  `*_tests.rs` files for large suites). A behavior change without a test
  is a bug report waiting to happen.
- Property tests and proptests must be deterministic — seed from
  `proptest-regressions/` when one lands.

## Extension specifics

- The webview (`extensions/vscode/webview`) is a Vite + React app whose
  build output lands in `extensions/vscode/media/storymap/` (gitignored;
  built by `npm run build:all` or the CI extension job).
- Pure-logic tests run under vitest (`npm test` from
  `extensions/vscode`); component tests are deliberately absent until the
  pure layer is covered.

## Licensing

By contributing you agree your contributions are licensed under the
repository's license (see `LICENSE`).
