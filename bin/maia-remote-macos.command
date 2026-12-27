#!/bin/bash
# Build the local Mac app for the current architecture and launch via Finder.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(uname -s)" != Darwin ]]; then
  echo 'Run this launcher on macOS.' >&2
  exit 1
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null || ! command -v node >/dev/null; then
  echo 'Install Node.js 22 or newer with npm and retry.' >&2
  exit 1
fi
unset ELECTRON_RUN_AS_NODE
if [[ ! -x desktop/node_modules/.bin/electron-builder ]]; then
  npm --prefix desktop ci --no-audit --no-fund
fi
node desktop/scripts/mac-app.js "${1:-${MAIA_REMOTE_SERVER:-wss://remote.maiaplatform.org/ws}}"
