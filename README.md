# Maia Remote

Cross-platform, lightweight remote desktop access built on WebRTC, reusing the signaling and real-time communication architecture of **Maia Meet**.

- [Technical & Commercial Proposal](docs/Proposal.md)
- [WebSocket & DataChannel Protocol](docs/PROTOCOL.md)
- [Roadmap & TODO](ROADMAP.md)
- [Deployment Guide (Nginx, Maia Edge, Docker, TURN)](deploy/README.md)

## Architecture

- **`server/`** — Node.js 22+ WebSocket signaling server, 9-digit Maia Address registry, Ed25519 challenge-response verification, session authorization, rate limiting, JSONL audit logs, webhooks, and `/admin/status`.
- **`client/`** — Shared HTML/CSS/JS interface and WebRTC P2P + DataChannel client (`EN`/`PT`/`ES` i18n, live `getStats()` telemetry, quality presets, clipboard/file transfer, touch gestures, and virtual keyboard for **Maia Remote Web** & **Mobile**).
- **`desktop/`** — Electron cross-platform desktop app (**Windows**, **macOS**, **Linux**) with `desktopCapturer`, multi-monitor selection, persistent Ed25519 identity, opt-in trusted devices, local audit log, and system tray.
- **`native/`** — C++17 OS-level input injection helpers (`SendInput` on Windows, `CGEvent` on macOS, `XTest` on Linux X11, and `xdg-desktop-portal` + `libei` on Linux Wayland).
- **`deploy/`** — `systemd`, Nginx reverse proxy, Maia Edge subpath routing, Docker Compose, and `coturn` templates.

## Quick Start (Signaling Server + Web Controller)

Requires **Node.js 22+**.

```bash
make configure
make install-deps
make test
make server-start
```

Open `http://127.0.0.1:3091/` in your browser for **Maia Remote Web** (controller mode). Supports deep-links such as `/?connect=482719305&name=Support`.

## Desktop App (Windows, macOS, Linux)

1. Build the native input helper for your OS (see [native/README.md](native/README.md)).
2. Launch the Electron app:

```bash
cd desktop
npm install
MAIA_REMOTE_SERVER=ws://127.0.0.1:3091/ws npm start
```

3. To package installers (`dmg`/`zip` for macOS, `nsis`/`portable` for Windows, `AppImage`/`deb` for Linux):

```bash
cd desktop
npm run build
```

## License

Apache License 2.0 — see [LICENSE](LICENSE).
