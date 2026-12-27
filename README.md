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
- **`bin/`** — Prebuilt native input helpers and 1-click launchers (`maia-remote.sh`, `maia-remote.bat`, `maia-remote.ps1`) tracked in Git so client machines can download and run **without compiling anything**.
- **`native/`** — C++17 source code for the OS-level input injection helpers (`SendInput` on Windows, `CGEvent` on macOS, `XTest` on Linux X11, and `xdg-desktop-portal` + `libei` on Linux Wayland).
- **`deploy/`** — `systemd`, Nginx reverse proxy, Maia Edge subpath routing, Docker Compose, and `coturn` templates.

## Quick Start — Client Machines (Download & Run, No Compilation)

Prebuilt native helpers and launchers live in [`bin/`](bin/README.md) and are committed to Git:

- **Linux & macOS:**
  ```bash
  ./bin/maia-remote.sh wss://your-server.example.com/ws
  ```
- **Windows:** double-click `bin\maia-remote.bat` or run:
  ```powershell
  .\bin\maia-remote.bat wss://your-server.example.com/ws
  ```

> **Tip:** copy `bin/server.conf.example` to `bin/server.conf` with your signaling URL so users can launch with a single click and zero arguments.

## Quick Start — Signaling Server + Web Controller

Requires **Node.js 22+**.

```bash
./bin/maia-remote.sh --server
# or: make configure && make install-deps && make test && make server-start
```

Open `http://127.0.0.1:3091/` in your browser for **Maia Remote Web** (controller mode). Supports deep-links such as `/?connect=482719305&name=Support`.

## Packaging Standalone Installers (Optional)

Prebuilt single-file installers (`AppImage`/`deb` for Linux, `portable`/`nsis` `.exe` for Windows, `dmg`/`zip` for macOS) are built automatically by `.github/workflows/release.yml`, or locally via:

```bash
cd desktop
npm install
npm run build
```

## License

Apache License 2.0 — see [LICENSE](LICENSE).
