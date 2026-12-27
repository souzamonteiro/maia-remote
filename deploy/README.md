# Deploying Maia Remote

Maia Remote is designed to run behind **Nginx** on a VPS or as an upstream service for **Maia Edge** in on-premise deployments, following the same conventions as Maia Meet.

## Configuration Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `HOST` | `127.0.0.1` | Bind IP (`127.0.0.1` behind local Nginx, or VPN/LAN IP for Maia Edge upstream) |
| `PORT` | `3091` | HTTP & WebSocket TCP port |
| `BASE_PATH` | `/` | `/` for a dedicated domain (e.g., `remote.example.com`) or `/maia-remote/` for subpath routing under Maia Apps |
| `ALLOWED_ORIGINS` | empty | Optional comma-separated allowed WebSocket origins |
| `ICE_SERVERS` | Google STUN | JSON array of STUN/TURN servers delivered to peers |
| `ICE_TRANSPORT_POLICY` | `all` | `all` or `relay` |

Health check endpoint: `GET <BASE_PATH>health`

## 1. On-Premise / VPS Installation (systemd)

```bash
sudo bash deploy/install.sh --host 127.0.0.1 --port 3091 --base-path /
```

Or for subpath routing under Maia Apps (`/maia-remote/`):

```bash
sudo bash deploy/install.sh --host 127.0.0.1 --port 3091 --base-path /maia-remote/
```

## 2. VPS Nginx + HTTPS (Certbot)

On the VPS (`10.77.0.1`), run [install-vps.sh](install-vps.sh) (make sure `nginx` and `certbot` are installed and DNS for `remote.maiaplatform.org` points to the VPS):

```bash
sudo bash deploy/install-vps.sh --domain remote.maiaplatform.org --upstream 10.77.0.2:3091 --email admin@maiaplatform.org
```

Or generate just the Nginx `location` snippet matching your `.env`:

```bash
node --env-file=.env deploy/render-nginx.mjs | sudo tee /etc/nginx/maia-remote-location.conf
```

Include `/etc/nginx/maia-remote-location.conf` inside your `server { ... }` block (see [nginx.conf.example](nginx.conf.example)) and reload Nginx:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

## 3. Docker (On-Premise / Containerized)

```bash
cp .env.example .env
docker compose -f deploy/docker-compose.yml up -d --build
```

## 4. TURN Server (`coturn`)

For reliable connections across strict corporate NATs and firewalls, deploy `coturn` using [turnserver.conf.example](turnserver.conf.example) and configure `ICE_SERVERS` in `.env`:

```dotenv
ICE_SERVERS='[{"urls":"stun:remote.example.com:3478"},{"urls":["turn:remote.example.com:3478?transport=udp","turns:remote.example.com:5349?transport=tcp"],"username":"maia-remote","credential":"replace-with-strong-password"}]'
```
