//! Wave-0 latency instrumentation (round-2 plan, §10 wave 0).
//!
//! Two fixed-bucket histograms recorded from the hot paths so later
//! round-2 decisions (R2-1B scoped analysis, R2-2B rename fast path)
//! are data-driven instead of extrapolated:
//!
//! - **Phase-1 write-lock wait** — how long a keystroke's synchronous
//!   phase waits for `inner.write()`. Today this is near-zero on the
//!   idle-worker bench; if R2-1's O(workspace) Phase-2 cycles ever
//!   couple structurally with typing, this histogram is the first place
//!   it shows (a keystroke arriving mid-cycle pays the remaining cycle).
//! - **Worker cycle duration** — the full analyze + publish cost of one
//!   single-flight diagnostics cycle, i.e. the unit of work R2-1 wants
//!   to right-size.
//!
//! Recording is lock-free (atomics) and nanosecond-cheap; every 1024
//! samples a summary line is emitted at `info` so a maintainer running
//! the server with normal logging sees the distribution without any
//! query surface.

use std::sync::atomic::{AtomicU64, Ordering};

/// Fixed bucket edges (microseconds) — powers of ten-ish around the
/// regimes that matter: sub-ms keystroke scale, one-file cycle scale,
/// full-workspace cycle scale.
const BUCKET_EDGES_US: [u64; 6] = [1_000, 5_000, 20_000, 50_000, 200_000, 1_000_000];

const BUCKET_LABELS: [&str; 7] = [
    "≤1ms",
    "1–5ms",
    "5–20ms",
    "20–50ms",
    "50–200ms",
    "200ms–1s",
    ">1s",
];

/// A fixed-bucket microsecond histogram over a latency measurement.
///
/// Shared by reference across tasks, so all mutation is through atomics;
/// `record_us` is safe to call from any thread including the keystroke
/// path.
#[derive(Debug, Default)]
pub struct LatencyHistogram {
    /// Total samples (also the summary-trigger counter).
    total: AtomicU64,
    /// Maximum observed sample, microseconds.
    max_us: AtomicU64,
    /// Cumulative sum of samples, microseconds (for the mean in the
    /// periodic summary).
    sum_us: AtomicU64,
    /// Per-bucket counts (len = BUCKET_EDGES_US + 1).
    buckets: [AtomicU64; BUCKET_EDGES_US.len() + 1],
}

impl LatencyHistogram {
    /// Record one sample given in microseconds.
    pub fn record_us(&self, us: u64) {
        let bucket = BUCKET_EDGES_US
            .iter()
            .position(|&edge| us <= edge)
            .unwrap_or(BUCKET_EDGES_US.len());
        self.buckets[bucket].fetch_add(1, Ordering::Relaxed);

        let prev_total = self.total.fetch_add(1, Ordering::Relaxed);
        self.sum_us.fetch_add(us, Ordering::Relaxed);

        // max: CAS loop (rare on the way up).
        let mut observed_max = self.max_us.load(Ordering::Relaxed);
        while us > observed_max {
            match self.max_us.compare_exchange_weak(
                observed_max,
                us,
                Ordering::Relaxed,
                Ordering::Relaxed,
            ) {
                Ok(_) => break,
                Err(actual) => observed_max = actual,
            }
        }

        // Periodic summary: every 1024 samples, on the sample that lands
        // exactly on the multiple (any one task; races just skip a line).
        if (prev_total + 1).is_multiple_of(1024) {
            let mean_us = self.sum_us.load(Ordering::Relaxed) as f64 / (prev_total + 1) as f64;
            let counts: Vec<u64> = self
                .buckets
                .iter()
                .map(|b| b.load(Ordering::Relaxed))
                .collect();
            let dist = BUCKET_LABELS
                .iter()
                .zip(&counts)
                .filter(|&(_, &c)| c > 0)
                .map(|(label, &c)| format!("{label}:{c}"))
                .collect::<Vec<_>>()
                .join(" ");
            tracing::info!(
                samples = prev_total + 1,
                mean_us = mean_us as u64,
                max_us = self.max_us.load(Ordering::Relaxed),
                distribution = %dist,
                "latency histogram summary"
            );
        }
    }
}

/// The server's latency instrumentation surface (wave 0).
///
/// Owned by [`crate::state::ServerState`] (outside the `RwLock` — the
/// whole point is to record lock wait times without taking the lock).
#[derive(Debug, Default)]
pub struct PerfStats {
    /// did_change Phase-1 `inner.write()` acquire wait, per keystroke.
    pub phase1_lock_wait: LatencyHistogram,
    /// One full single-flight diagnostics worker cycle (analyze + publish).
    pub worker_cycle: LatencyHistogram,
}
