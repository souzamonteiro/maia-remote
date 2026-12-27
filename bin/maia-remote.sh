#!/usr/bin/env bash
set -euo pipefail

# Maia Remote - 1-click launcher for Linux & macOS (zero compilation on client machines)
# Usage:
#   ./bin/maia-remote.sh                            # Launch desktop client (uses bin/server.conf or default)
#   ./bin/maia-remote.sh wss://remote.example/ws    # Launch desktop client pointing to a specific server
#   ./bin/maia-remote.sh --server                   # Start the signaling server

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "[Maia Remote] Error: Node.js 20+ is required. Install from https://nodejs.org/" >&2
  exit 1
fi

# Load optional bin/server.conf if MAIA_REMOTE_SERVER is not already set in env
if [[ -z "${MAIA_REMOTE_SERVER:-}" && -f "${SCRIPT_DIR}/server.conf" ]]; then
  # shellcheck disable=SC1090
  source "${SCRIPT_DIR}/server.conf"
fi

if [[ "${1:-}" == "--server" ]]; then
  if [[ ! -d "${ROOT_DIR}/server/node_modules" ]]; then
    echo "[Maia Remote] Installing signaling server dependencies (first run only)..."
    npm --prefix "${ROOT_DIR}/server" install --no-audit --no-fund
  fi
  if [[ ! -f "${ROOT_DIR}/.env" && -f "${ROOT_DIR}/.env.example" ]]; then
    cp "${ROOT_DIR}/.env.example" "${ROOT_DIR}/.env"
  fi
  echo "[Maia Remote] Starting signaling server..."
  exec npm --prefix "${ROOT_DIR}/server" start
fi

if [[ -n "${1:-}" ]]; then
  export MAIA_REMOTE_SERVER="$1"
fi

# Ensure prebuilt native helper binaries are executable on Linux/macOS
chmod +x "${SCRIPT_DIR}/linux/"* 2>/dev/null || true
chmod +x "${SCRIPT_DIR}/darwin/maia-input-helper" 2>/dev/null || true

if [[ ! -d "${ROOT_DIR}/desktop/node_modules" ]]; then
  echo "[Maia Remote] Preparing desktop runtime (first run only, no compilation needed)..."
  npm --prefix "${ROOT_DIR}/desktop" install --no-audit --no-fund
fi

echo "[Maia Remote] Launching desktop client (server: ${MAIA_REMOTE_SERVER:-ws://127.0.0.1:3091/ws})..."
exec npm --prefix "${ROOT_DIR}/desktop" start
