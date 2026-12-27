#!/usr/bin/env bash
set -euo pipefail

# On-premise / VPS installer for Maia Remote signaling server.
# Compatible with Maia Edge and Nginx reverse proxy setups.
# Usage: sudo bash deploy/install.sh [--base-path /maia-remote/] [--port 3091] [--host 127.0.0.1]

BASE_PATH="${BASE_PATH:-/}"
PORT="${PORT:-3091}"
HOST="${HOST:-127.0.0.1}"
INSTALL_ROOT="/opt/maia-remote"
ETC_DIR="/etc/maia-remote"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --base-path)
      [[ $# -ge 2 ]] || { echo "Missing value for --base-path (e.g. / or /maia-remote/)" >&2; exit 1; }
      BASE_PATH="$2"; shift 2 ;;
    --port)
      [[ $# -ge 2 ]] || { echo "Missing value for --port" >&2; exit 1; }
      PORT="$2"; shift 2 ;;
    --host)
      [[ $# -ge 2 ]] || { echo "Missing value for --host" >&2; exit 1; }
      HOST="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
RELEASE_DIR="${INSTALL_ROOT}/releases/$(date +%Y%m%d%H%M%S)"

if ! id -u maia >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin maia
fi

install -d -m 0755 "${RELEASE_DIR}/server" "${RELEASE_DIR}/client" "${ETC_DIR}"
cp -a "${REPO_ROOT}/server/." "${RELEASE_DIR}/server/"
cp -a "${REPO_ROOT}/client/." "${RELEASE_DIR}/client/"

npm --prefix "${RELEASE_DIR}/server" ci --omit=dev --ignore-scripts

if [[ ! -f "${ETC_DIR}/remote.env" ]]; then
  cp "${REPO_ROOT}/.env.example" "${ETC_DIR}/remote.env"
  sed -i "s|^HOST=.*|HOST=${HOST}|" "${ETC_DIR}/remote.env"
  sed -i "s|^PORT=.*|PORT=${PORT}|" "${ETC_DIR}/remote.env"
  sed -i "s|^BASE_PATH=.*|BASE_PATH=${BASE_PATH}|" "${ETC_DIR}/remote.env"
fi

chown -R maia:maia "${INSTALL_ROOT}"
chmod 0640 "${ETC_DIR}/remote.env"
chown root:maia "${ETC_DIR}/remote.env"

ln -sfn "${RELEASE_DIR}" "${INSTALL_ROOT}/current"
install -m 0644 "${SCRIPT_DIR}/maia-remote.service" /etc/systemd/system/maia-remote.service
systemctl daemon-reload
systemctl enable maia-remote
systemctl restart maia-remote

echo "Maia Remote installed at ${RELEASE_DIR} and running on http://${HOST}:${PORT}${BASE_PATH}"
echo "Health check: curl -fsS http://${HOST}:${PORT}${BASE_PATH}health"
