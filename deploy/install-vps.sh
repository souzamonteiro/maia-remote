#!/usr/bin/env bash
set -euo pipefail

# VPS Nginx + Let's Encrypt installer for Maia Remote.
# Mirrors Maia Meet's VPS topology:
#   Browser -> VPS Nginx (:443 HTTPS/WSS) -> WireGuard VPN -> 10.77.0.2:3091
#
# Usage:
#   sudo bash deploy/install-vps.sh --domain remote.maiaplatform.org --upstream 10.77.0.2:3091 --email admin@maiaplatform.org

DOMAIN="remote.maiaplatform.org"
UPSTREAM="10.77.0.2:3091"
EMAIL=""
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)
      [[ $# -ge 2 ]] || { echo "Missing value for --domain" >&2; exit 1; }
      DOMAIN="$2"; shift 2 ;;
    --upstream)
      [[ $# -ge 2 ]] || { echo "Missing value for --upstream" >&2; exit 1; }
      UPSTREAM="$2"; shift 2 ;;
    --email)
      [[ $# -ge 2 ]] || { echo "Missing value for --email" >&2; exit 1; }
      EMAIL="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

SITE_AVAIL="/etc/nginx/sites-available/${DOMAIN}.conf"
SITE_ENABLED="/etc/nginx/sites-enabled/${DOMAIN}.conf"
WEBROOT="/var/www/certbot"
CERT_DIR="/etc/letsencrypt/live/${DOMAIN}"
FULLCHAIN="${CERT_DIR}/fullchain.pem"
PRIVKEY="${CERT_DIR}/privkey.pem"

echo "Checking backend health at http://${UPSTREAM}/health ..."
if [[ "${DRY_RUN}" -eq 0 ]]; then
  curl -fsS --max-time 5 "http://${UPSTREAM}/health" >/dev/null
  echo "Backend healthy."
else
  echo "[dry-run] Would check http://${UPSTREAM}/health"
fi

write_http_acme_vhost() {
  cat > "${SITE_AVAIL}" <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    location /.well-known/acme-challenge/ {
        root ${WEBROOT};
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}
EOF
}

write_https_vhost() {
  cat > "${SITE_AVAIL}" <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    location /.well-known/acme-challenge/ {
        root ${WEBROOT};
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}

server {
    listen 443 ssl http2;
    server_name ${DOMAIN};

    ssl_certificate ${FULLCHAIN};
    ssl_certificate_key ${PRIVKEY};

    location ^~ / {
        proxy_pass http://${UPSTREAM};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }
}
EOF
}

if [[ "${DRY_RUN}" -eq 1 ]]; then
  echo "[dry-run] Would configure ${SITE_AVAIL} -> http://${UPSTREAM}"
  echo "[dry-run] Would issue/verify TLS cert for ${DOMAIN} via certbot webroot (${WEBROOT})"
  exit 0
fi

mkdir -p "${WEBROOT}"

if [[ ! -f "${FULLCHAIN}" || ! -f "${PRIVKEY}" ]]; then
  echo "Issuing Let's Encrypt certificate for ${DOMAIN}..."
  write_http_acme_vhost
  ln -sfn "${SITE_AVAIL}" "${SITE_ENABLED}"
  nginx -t && systemctl reload nginx

  CERTBOT_ARGS=(certonly --webroot -w "${WEBROOT}" -d "${DOMAIN}" --non-interactive --agree-tos)
  if [[ -n "${EMAIL}" ]]; then
    CERTBOT_ARGS+=(--email "${EMAIL}")
  else
    CERTBOT_ARGS+=(--register-unsafely-without-email)
  fi
  certbot "${CERTBOT_ARGS[@]}"
fi

write_https_vhost
ln -sfn "${SITE_AVAIL}" "${SITE_ENABLED}"
nginx -t && systemctl reload nginx

echo "VPS Nginx + HTTPS configured for https://${DOMAIN}/ -> http://${UPSTREAM}"
