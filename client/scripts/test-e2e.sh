#!/usr/bin/env bash
# Runs the Playwright e2e suite. On machines without root access (e.g. some
# WSL setups), `playwright install --with-deps` can't install the browser's
# OS-level shared libraries (libnspr4, libnss3, libasound2). This script
# detects that case, fetches those libraries into a local user-writable
# cache with `apt-get download` + `dpkg-deb -x` (no root needed), and points
# LD_LIBRARY_PATH at them. On a machine that already has the libraries
# system-wide (or ran `sudo npx playwright install --with-deps`), this is a
# no-op.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLIENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CACHE_DIR="${PLAYWRIGHT_MISSING_LIBS_DIR:-$HOME/.cache/pw-missing-libs}"
API_DIR="$CLIENT_DIR/../src/Api"
# Only ever the e2e database: the real budget.db sits in the same folder and must never be touched.
E2E_DB_FILES=("$API_DIR/e2e.db" "$API_DIR/e2e.db-shm" "$API_DIR/e2e.db-wal")
TMP_DIR=""

# One EXIT trap for everything, since a second `trap ... EXIT` would replace the first. Bash runs it
# on a normal exit, on a `set -e` failure and on INT/TERM, so Ctrl-C cleans up too.
cleanup() {
  if [ -n "$TMP_DIR" ]; then rm -rf "$TMP_DIR"; fi
  rm -f "${E2E_DB_FILES[@]}"
}
trap cleanup EXIT

find_chromium_binary() {
  find "$HOME/.cache/ms-playwright" -maxdepth 4 -type f \
    \( -iname "chrome-headless-shell" -o -iname "headless_shell" -o -iname "chrome" \) 2>/dev/null | head -1
}

has_missing_libs() {
  local bin="$1"
  [ -n "$bin" ] && ldd "$bin" 2>/dev/null | grep -q "not found"
}

CHROMIUM_BIN="$(find_chromium_binary)"

if has_missing_libs "$CHROMIUM_BIN"; then
  if [ ! -d "$CACHE_DIR/usr/lib/x86_64-linux-gnu" ]; then
    echo "Playwright's browser is missing shared libraries; fetching a local copy (no root needed)..." >&2
    TMP_DIR="$(mktemp -d)"
    (cd "$TMP_DIR" && apt-get download libnspr4 libnss3 libasound2t64)
    mkdir -p "$CACHE_DIR"
    for deb in "$TMP_DIR"/*.deb; do
      dpkg-deb -x "$deb" "$CACHE_DIR"
    done
  fi
  export LD_LIBRARY_PATH="$CACHE_DIR/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
fi

# The e2e database is a fixture, not a record: every spec writes accounts, categories, transactions
# and rules into it under unique names and never cleans up. Left to accumulate it slows the ledger's
# reloads until assertions that race a round-trip start failing, so it is deleted at both ends of a
# run:
# - At the start, here. The EXIT trap is skipped when the shell is hard-killed (SIGKILL, a closed
#   terminal), so the next run can't assume the last one cleaned up after itself.
# - At the end, by the EXIT trap above, whether the run passed, failed or was interrupted, so the
#   database doesn't sit beside the real budget.db until the next run.
# The end-of-run delete lives here rather than in a Playwright globalTeardown on purpose: Playwright
# stops its webServer processes only *after* globalTeardown, so at that point the API still holds
# the SQLite file open and can write -wal / -shm back as it shuts down. Once `npx playwright test`
# has returned, the servers are gone and deleting is safe.
rm -f "${E2E_DB_FILES[@]}"

cd "$CLIENT_DIR"
# Not `exec`: the shell has to outlive Playwright for the EXIT trap to run. The exit code is kept, so
# a failing run still fails CI.
status=0
npx playwright test "$@" || status=$?
exit "$status"
