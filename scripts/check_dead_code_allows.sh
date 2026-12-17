#!/usr/bin/env bash
# R2-8B (round-2 plan): #[allow(dead_code)] drift gate.
#
# Round 1 excised every #[allow(dead_code)] from the crates tree — the
# "write-ahead-of-wiring" parking lot that produced three generations of
# orphaned position-finders. This gate keeps it excised: any NEW allow
# outside scripts/dead-code-allowlist.txt fails the job.
#
# The allowlist format is one `crates/.../file.rs` path per line (comments
# with # allowed). A path in the allowlist permits any number of allows in
# that file — each entry needs a one-line reason + review date in the
# review that adds it, and entries should get deleted when their allows
# get wired or removed.
#
# Usage: bash scripts/check_dead_code_allows.sh   (from the repo root)

set -euo pipefail

ALLOWLIST="scripts/dead-code-allowlist.txt"
cd "$(dirname "$0")/.."

# Collect files containing at least one #[allow(dead_code)].
violations=$(grep -rl '#\[allow(dead_code)\]' crates --include='*.rs' || true)

if [ -z "$violations" ]; then
  echo "dead-code-allow gate: clean (no #[allow(dead_code)] in crates/)."
  exit 0
fi

# Any file with allows must be allowlisted.
unapproved=0
while IFS= read -r file; do
  if ! grep -qxF "$file" "$ALLOWLIST" 2>/dev/null; then
    echo "dead-code-allow gate: NEW #[allow(dead_code)] in $file — not in $ALLOWLIST." >&2
    unapproved=$((unapproved + 1))
  fi
done <<< "$violations"

if [ "$unapproved" -gt 0 ]; then
  echo "dead-code-allow gate: $unapproved file(s) with unallowlisted #[allow(dead_code)]." >&2
  echo "Either wire the code, delete it, or add the file to $ALLOWLIST with a reason + review date." >&2
  exit 1
fi

echo "dead-code-allow gate: all #[allow(dead_code)] occurrences are allowlisted."
