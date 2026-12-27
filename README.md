# Maia Remote

Cross-platform, lightweight remote desktop access built on WebRTC, reusing the signaling and real-time communication architecture of **Maia Meet**.

**[Install the server](#install-server)** · **[Update the server](#update-server)** · [Install the desktop client](#1-installing-on-client-machines-end-users)

- [Technical & Commercial Proposal](docs/Proposal.md)
- [WebSocket & DataChannel Protocol](docs/PROTOCOL.md)
- [Prebuilt Native Helpers & Launchers (`bin/`)](bin/README.md)
- [Native Input Helpers Source (`native/`)](native/README.md)
- [Server Deployment Guide (systemd, Nginx, Docker, TURN)](deploy/README.md)
- [Roadmap & TODO](ROADMAP.md)

---

## How Maia Remote Works

Maia Remote has three parts:

| Component | Location | Purpose |
| :--- | :--- | :--- |
| **Signaling Server** | `server/` | Node.js 22+ HTTP + WebSocket server. Assigns 9-digit Maia Addresses, verifies Ed25519 device identities, handles session approval, and serves the Web Controller UI. |
| **Desktop App** | `desktop/` + `bin/` | Electron application (Linux, Windows, macOS). Required on any computer that wants to **be controlled** (shares screen + injects remote mouse/keyboard events via native helpers). Can also act as a controller. |
| **Web Controller** | `client/` | Browser UI served directly by the signaling server. Allows a technician to **control** a remote desktop from any browser or mobile device with zero installation. |

---

## 1. Installing on Client Machines (End Users)

Client machines **do not need to compile anything**. Prebuilt native input helpers for Linux (X11 + Wayland), Windows (`.exe` + `.ps1` fallback), and macOS (Universal binary + `.jxa` fallback) are tracked directly in [`bin/`](bin/README.md).

### Prerequisites

- If running via the `.deb` / `.AppImage` / `.exe` / `.dmg` standalone installer: **no Node.js required**.
- If running directly from the repository (`./bin/maia-remote.sh` or `bin\maia-remote.bat`): **Node.js 22+**.

### Linux

#### Option A — Standalone Package (`.deb` or `.AppImage`)

1. Download the `.deb` or `.AppImage` from [GitHub Releases](https://github.com/souzamonteiro/maia-remote/releases) (or build locally in [Section 3](#3-building-from-source-maintainers--developers)).
2. Install the `.deb` on Ubuntu/Debian:
   ```bash
   sudo apt install --reinstall ./maia-remote-desktop_*_amd64.deb
   ```
   Or run the `.AppImage` directly:
   ```bash
   chmod +x "Maia Remote-"*.AppImage
   ./"Maia Remote-"*.AppImage
   ```
3. Launch **Maia Remote** from your application menu, or from a terminal pointing to your signaling server:
   ```bash
   maia-remote-desktop --server=wss://your-server.example.com/ws
   ```

#### Option B — Run Directly from the Repository (No C++ Compilation)

```bash
git clone https://github.com/souzamonteiro/maia-remote.git
cd maia-remote
./bin/maia-remote.sh wss://your-server.example.com/ws
```

On GNOME Wayland, select the entire monitor in the system picker. When control is enabled, approve the separate remote input prompt after the video starts. Ending the session closes the input helper. Reconnect if you declined control.

The launcher uses the checkout's `desktop/`, `client/` and `bin/linux/` files. Restart it after updating the checkout on each computer. Installing a Debian package updates the application launched from the menu or with `maia-remote-desktop`. Rebuild it with `npm --prefix desktop run build:linux` after changing the client. The signaling service and hosted web client have their own installer, `deploy/install.sh`.

### Windows

Run **Maia Remote Setup** to install the application with a Start menu entry and a desktop shortcut. Remove it from **Settings → Apps → Installed apps**. The separate portable executable does not install shortcuts.

Double-click `bin\maia-remote.bat`, or run from PowerShell / Command Prompt:

```powershell
.\bin\maia-remote.bat wss://your-server.example.com/ws
```

The launcher uses `bin\win32\maia-input-helper.exe` when present and automatically falls back to the zero-compile Win32 `SendInput` helper (`bin\win32\maia-input-helper.ps1`).

### macOS

Open the DMG for your Mac (Intel or Apple Silicon), drag **Maia Remote** to **Applications**, eject the disk image, and launch the installed app. Local builds may be unsigned. Verify the source and signature before granting screen or control access.

To build a local **Maia Remote.app**, quit any running development instance and double-click `bin/maia-remote-macos.command` in Finder. This requires Node.js 22+ with npm. It builds for the current architecture, bundles the public Maia server URL, and opens the app. For subsequent launches, open the app under `desktop/dist/local-mac/mac*/` directly. To use a different server, pass its WebSocket URL as the first argument to the command. An existing user profile server configuration takes precedence over the bundled default.

For development, launch Electron directly from the repository. When using an integrated terminal, check the application named in the macOS permission dialog before granting access.

```bash
./bin/maia-remote.sh wss://your-server.example.com/ws
```

Enable **Screen Recording** and **Accessibility** permissions in **System Settings → Privacy & Security** so remote viewing and mouse/keyboard control work.

### Pre-Configuring a Default Server URL (1-Click Launch)

Packaged apps connect to `wss://remote.maiaplatform.org/ws` by default. For self-hosted deployments, set the server override before first launch. The Linux Debian package installs the launcher in the applications menu.

To regenerate the platform icons from `client/images/maia-remote.svg` on Linux x64, install Inkscape and ImageMagick, run `npm --prefix desktop ci`, then `bash desktop/scripts/icons.sh`.


To avoid typing the server URL every time:

- **Repository launchers (`bin/maia-remote.sh` / `bin/maia-remote.bat`):** copy `bin/server.conf.example` to `bin/server.conf` and set:
  ```dotenv
  MAIA_REMOTE_SERVER=wss://your-server.example.com/ws
  ```
- **Installed desktop app (`.deb` / `.AppImage`):** create `~/.config/maia-remote-desktop/server.conf` with the same `MAIA_REMOTE_SERVER=...` line, or launch with `--server=wss://...`.

### Web Controller (Browser-Only)

Open your signaling server URL in any modern browser (default local URL: `http://127.0.0.1:3091/`). Enter the remote computer's 9-digit Maia Address and click **Connect**. Deep-links such as `/?connect=482719305&name=Support` are supported.

---

<a id="install-server"></a>

## 2. Installing the Signaling Server

Use `deploy/install.sh` on the Ubuntu or Debian machine that runs the signaling service and hosts the web controller. The `.deb` installs only the desktop application. The server can run without a graphical desktop.

### First installation with systemd

Install Git, curl, npm and Node.js 22 or newer. The systemd service runs `/usr/bin/node`, so check that binary even if your shell uses a different Node.js version.

```bash
/usr/bin/node --version
sudo npm --version
git clone https://github.com/souzamonteiro/maia-remote.git
cd maia-remote
```

If you already have a checkout, go directly to its root. Choose **one** of the following configurations.

**Maia Edge with a private upstream.** The deployment at `remote.maiaplatform.org` uses the server's VPN address `10.77.0.2`. Replace it with the address assigned to your server if different.

```bash
sudo bash deploy/install.sh --host 10.77.0.2 --port 3091 --base-path /
```

Configure Maia Edge to forward HTTPS and WebSocket upgrades for this domain to `http://10.77.0.2:3091`, preserving the request path. The browser opens `https://remote.maiaplatform.org/` and desktop clients connect to `wss://remote.maiaplatform.org/ws`.

**Nginx on the same machine.** Bind to loopback and follow the [Nginx and TLS guide](deploy/README.md).

```bash
sudo bash deploy/install.sh --host 127.0.0.1 --port 3091 --base-path /
```

The installer creates the `maia` service account if needed, installs production dependencies, enables `maia-remote.service` at boot and starts it. Configure the reverse proxy and TLS separately.

<a id="update-server"></a>

### Update or reinstall the server

Check for active sessions before updating. Restarting the service disconnects clients. For the Maia Edge deployment, run the following from the existing checkout, adjusting its path if needed.

```bash
cd ~/projects/maia-remote
curl -fsS https://remote.maiaplatform.org/health
```

When `activeSessions` is zero, update the checkout and deploy.

```bash
git pull --ff-only && sudo bash deploy/install.sh --host 10.77.0.2 --port 3091 --base-path /
```

Each run copies `server/` and `client/` into a new directory under `/opt/maia-remote/releases/`, updates `/opt/maia-remote/current` and restarts the service. Desktop applications are updated separately.

**Existing settings are preserved.** The installer applies `--host`, `--port` and `--base-path` only when creating `/etc/maia-remote/remote.env`. To change these settings later, edit that file and restart the service.

```bash
sudoedit /etc/maia-remote/remote.env
sudo systemctl restart maia-remote
```

### Verify the deployment

```bash
systemctl status maia-remote --no-pager
curl -fsS http://10.77.0.2:3091/health
curl -fsS https://remote.maiaplatform.org/health
```

Both endpoints should return JSON with `"status":"ok"`. For local Nginx, use `http://127.0.0.1:3091/health` and your own public domain. If the private check fails, inspect the service logs with `sudo journalctl -u maia-remote -n 50 --no-pager`. If only the public check fails, check DNS, TLS and the proxy route to the upstream.

See the [deployment guide](deploy/README.md) for subpath routing, Docker Compose and TURN.

### Quick Local Run (Development / LAN Testing)

```bash
cp .env.example .env
npm --prefix server install
npm --prefix server test
npm --prefix server start
```

Or in one command:

```bash
./bin/maia-remote.sh --server
```

Then open `http://127.0.0.1:3091/` in your browser or check health with:

```bash
curl -fsS http://127.0.0.1:3091/health
```

---

## 3. Building from Source (Maintainers & Developers)

### Step 1 — Install Build Dependencies (Ubuntu / Debian)

```bash
sudo apt-get update
sudo apt-get install -y g++ libx11-dev libxtst-dev libei-dev libsystemd-dev
```

*(Optional, to cross-compile the Windows `.exe` input helper on Linux: `sudo apt-get install -y mingw-w64`.)*

### Step 2 — Compile Native Input Helpers (`bin/`)

```bash
# Linux X11 + Wayland helpers -> bin/linux/
make native-linux

# macOS (on macOS with Xcode Command Line Tools) -> bin/darwin/
make native-macos

# Windows (cross-compile on Linux with mingw-w64) -> bin/win32/
make native-win
```

### Step 3 — Run Server Tests

```bash
npm --prefix server install
npm --prefix server test
```

### Step 4 — Build Desktop Installers (`.deb` and `.AppImage`)

```bash
npm --prefix desktop install
npm --prefix desktop run build:linux
```

The generated installers are written to `desktop/dist/`:
- `desktop/dist/maia-remote-desktop_0.1.0_amd64.deb`
- `desktop/dist/Maia Remote-0.1.0.AppImage`

To install or reinstall the freshly built `.deb` on this machine:

```bash
sudo apt install --reinstall ./desktop/dist/maia-remote-desktop_0.1.0_amd64.deb
```

Multi-OS installers (Linux, Windows, macOS) are also built automatically by `.github/workflows/release.yml` when pushing a version tag (`v*`), and native helpers are rebuilt by `.github/workflows/build-native-bin.yml`.

---

## Troubleshooting

- **Server connects, screen shares, but mouse/keyboard do not respond on Linux:**
  - Verify `bin/linux/maia-input-helper-x11` and `bin/linux/maia-input-helper-wayland` are executable (`chmod +x bin/linux/*`).
  - On Wayland, confirm you accepted the OS RemoteDesktop permission prompt.
- **Desktop app connects to `127.0.0.1:3091` instead of your remote server:**
  - Pass `--server=wss://your-server.example.com/ws`, set `MAIA_REMOTE_SERVER`, or configure `bin/server.conf` / `~/.config/maia-remote-desktop/server.conf`.
- **WebRTC fails across corporate networks / strict NATs:**
  - Configure a `coturn` TURN server and set `ICE_SERVERS` in `/etc/maia-remote/remote.env` (see [`deploy/README.md`](deploy/README.md)).

---

## License

Apache License 2.0 — see [LICENSE](LICENSE).
