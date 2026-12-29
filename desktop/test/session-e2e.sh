#!/usr/bin/env bash
# Linux integration test. Run only in a new X display with a private clipboard.
set -euo pipefail
cd "$(dirname "$0")/../.."
export MAIA_TMP=$(mktemp -d)
export HOST=127.0.0.1 PORT=17568 ICE_SERVERS='[]' XDG_SESSION_TYPE=x11
export MAIA_REMOTE_SERVER="ws://$HOST:$PORT/ws"
unset ELECTRON_RUN_AS_NODE WAYLAND_DISPLAY
node server/src/server.js &
srv=$!
trap 'kill "$srv" 2>/dev/null || true; rm -rf -- "$MAIA_TMP"' EXIT
sleep 1
kill -0 "$srv"
# Independent X servers prevent a local copy from passing as a remote write.
ROLE=A timeout 90 xvfb-run -a -n 90 desktop/node_modules/.bin/electron desktop/test/session-peer.cjs &
a=$!
ROLE=B timeout 90 xvfb-run -a -n 150 desktop/node_modules/.bin/electron desktop/test/session-peer.cjs &
b=$!
result=0
wait "$a" || result=$?
wait "$b" || result=$?
exit "$result"
