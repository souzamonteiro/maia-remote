# Maia Remote — Roadmap & TODO

This document tracks implementation progress against [docs/Proposal.md](docs/Proposal.md).

---

## Phase 1 — Proof of Concept & Cross-Platform Foundation (Current)

### Completed
- [x] Project structure (`server/`, `client/`, `desktop/`, `native/`, `deploy/`, `.github/workflows/`)
- [x] Node.js 22+ WebSocket signaling server (`server/src/server.js`)
- [x] 9-digit Maia Address registry (`server/src/registry.js`)
- [x] Explicit session request/authorization state machine (`pending` -> `active` -> `closed`)
- [x] Ed25519 cryptographic device identity and challenge-response verification (`auth.challenge` / `signature`)
- [x] Shared Web UI & WebRTC P2P + `RTCDataChannel` client (`client/`)
- [x] Normalized (`0..1`) mouse, wheel, and keyboard capture with `releaseAll` safety on blur/disconnect (`client/js/input-capture.js`)
- [x] Electron desktop app with `desktopCapturer`, multi-monitor selector, and Linux sandbox launcher (`desktop/`)
- [x] Cross-platform C++17 native input helpers:
  - [x] Windows (`native/windows/input_helper.cpp` — Win32 `SendInput`)
  - [x] macOS (`native/macos/input_helper.cpp` — CoreGraphics `CGEvent`)
  - [x] Linux X11 (`native/linux/input_helper_x11.cpp` — `XTest`)
  - [x] Linux Wayland (`native/linux/input_helper_wayland.cpp` — `xdg-desktop-portal` + `libei`)
- [x] Automated server unit & integration tests (`npm --prefix server test`)
- [x] GitHub Actions CI workflow for server tests and native builds (`.github/workflows/ci.yml`)

### Remaining in Phase 1
- [x] Compile `maia-input-helper-x11` and `maia-input-helper-wayland` on Linux (`make native-linux`)
- [x] Validate screen sharing and remote control in both directions between Linux and macOS and from a web controller to Linux (manual testing, December 2026)
- [ ] Verify that the host retains its display when switching KVM inputs
- [ ] Verify multi-monitor coordinate mapping across different screen resolutions and DPI scaling

---

## Phase 2 — Internet Connectivity & Infrastructure

- [x] Nginx reverse proxy configuration & generator (`deploy/render-nginx.mjs`, `deploy/nginx.conf.example`)
- [x] Systemd service & on-premise/VPS installer compatible with Maia Edge (`deploy/install.sh`, `deploy/maia-remote.service`)
- [x] Docker/Compose & `coturn` TURN server templates (`deploy/Dockerfile`, `deploy/docker-compose.yml`, `deploy/turnserver.conf.example`)
- [x] Recent Connections history in controller UI (`localStorage` quick-select chips)
- [x] Deploy public signaling with TLS at `wss://remote.maiaplatform.org/ws`
- [ ] Provision and configure a TURN server (`coturn`) in `.env` (`ICE_SERVERS`) for strict NAT/firewall traversal
- [ ] Validate P2P direct connection vs. TURN relay fallback (`ICE_TRANSPORT_POLICY=relay`) over the Internet

---

## Phase 3 — Cross-Platform Packaging & Distribution

- [x] Multi-OS installer release workflow for Linux (`AppImage`/`deb`), macOS (`dmg`/`zip`), and Windows (`nsis`/`portable`) in `.github/workflows/release.yml`
- [x] Build Linux installers (`AppImage` and `deb`)
- [ ] Build macOS (`dmg`/`zip`) and Windows (`nsis`/`portable`) installers
- [ ] Test macOS Screen Recording and Accessibility permission prompts in the standalone Maia Remote.app launched from Finder
- [ ] Test Windows UAC/elevated window behavior and keyboard mapping (including international/ABNT2 layouts)
- [ ] Configure code signing certificates (Apple Developer ID for macOS Gatekeeper; Authenticode for Windows SmartScreen)
- [ ] Publish v0.1.0 distributable installers

---

## Phase 4 — Security Hardening & Performance

- [x] Add per-IP / per-address rate limiting for `session.request` brute-force protection (`SESSION_REQUEST_LIMIT`)
- [x] Add persistent server-side session audit logs (`AUDIT_LOG_PATH` JSONL)
- [x] Implement initial WebRTC desktop track tuning (`contentHint = 'detail'`) and quality presets (`Office` / `Balanced` / `Smooth`)
- [x] Implement secondary `DataChannel` (`transfer`) for clipboard synchronization and chunked file transfer (gated by `transferFiles` permission)
- [x] Add local session audit logs (`desktop/src/local-audit.js`) and automatic reconnection handling (WebSocket backoff + WebRTC ICE restart)
- [x] Add Web/Mobile controller-only mode (touch gestures, virtual keyboard proxy, `Right Click`, `Esc`, `Ctrl+Alt+Del`) and ABNT2/Numpad keymaps across all native helpers
- [x] Add live WebRTC session telemetry (`getStats()` RTT ms, FPS, resolution, Mbps)
- [ ] Benchmark LAN (< 80 ms) and Internet (< 150 ms) latency targets in real-world sessions

---

## Phase 5 — Commercial Pilot & Ecosystem Integration

- [ ] Controlled pilot deployment with initial partner organization (Elton's company)
- [x] Integrate session launch deep-links (`?connect=...&name=...`), webhook callbacks (`WEBHOOK_URL`), and protected admin status API (`ADMIN_TOKEN` / `/admin/status`) for **Maia Connect** and **Maia Meet**
- [x] Implement opt-in unattended access for cryptographically verified trusted devices (`desktop/src/trusted-peers.js`) and document protocol ([docs/PROTOCOL.md](docs/PROTOCOL.md))
- [ ] Evaluate **Generation 2 (Maia Remote Engine)**: dirty-region detection, selective region updates, and local cursor rendering
