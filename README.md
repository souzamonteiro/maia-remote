# Maia Remote

Cross-platform, lightweight remote desktop access built on WebRTC, reusing the signaling and real-time communication architecture of **Maia Meet**.

**[Download installers](#downloads)** · **[Install the server](#install-server)** · **[Update the server](#update-server)** · [Install the desktop client](#1-installing-on-client-machines-end-users)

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

<a id="downloads"></a>

### Download Maia Remote 0.1.6

Choose your operating system below. The packaged apps include the desktop runtime and connect to `wss://remote.maiaplatform.org/ws` by default. No Git, Node.js or build tools are required for direct downloads.

| Platform | Installer | Portable or ZIP |
| --- | --- | --- |
| Ubuntu / Debian x86-64 | [DEB](https://raw.githubusercontent.com/souzamonteiro/maia-remote/main/desktop/dist/maia-remote-desktop_0.1.6_amd64.deb) | [AppImage](https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/Maia%20Remote-0.1.6.AppImage) |
| Windows x64 | [Setup.exe](https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/windows/Maia%20Remote%20Setup%200.1.6.exe) | [Portable EXE](https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/windows/Maia%20Remote%200.1.6.exe) |
| macOS Apple Silicon | [DMG](https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/macos/Maia%20Remote-0.1.6-arm64.dmg) | [ZIP](https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/macos/Maia%20Remote-0.1.6-arm64-mac.zip) |
| macOS Intel | [DMG](https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/macos/Maia%20Remote-0.1.6.dmg) | [ZIP](https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/macos/Maia%20Remote-0.1.6-mac.zip) |

[Browse the installation files](desktop/dist/) · [SHA-256 checksums](desktop/dist/SHA256SUMS.txt)

### Installing from a Git checkout

Run the commands below from the **repository root**. For a new checkout, run `git clone https://github.com/souzamonteiro/maia-remote.git` and then `cd maia-remote`. For an existing checkout, run `git pull --ff-only` first.

The **DEB is stored directly in Git**. The other seven packages use Git LFS. If you cloned without Git LFS and need those packages, install Git LFS, then run `git lfs install --local` and `git lfs pull`. You can also download just one file from the table above. A small text file starting with `version https://git-lfs.github.com/spec/v1` is a pointer.

### Linux

#### Option A — Standalone package

Install or update from the repository root on Ubuntu or Debian:

```bash
sudo apt install --reinstall ./desktop/dist/maia-remote-desktop_0.1.6_amd64.deb
```

If you downloaded just the DEB, open a terminal in the folder containing the file and run:

```bash
sudo apt install --reinstall ./maia-remote-desktop_0.1.6_amd64.deb
```

Launch **Maia Remote** from the applications menu. To run the AppImage from a checkout with Git LFS:

```bash
chmod +x "./desktop/dist/Maia Remote-0.1.6.AppImage"
"./desktop/dist/Maia Remote-0.1.6.AppImage"
```

#### Option B — Run directly from source

The source launchers require Node.js 22+ and npm. Native helpers are included in [bin/](bin/README.md).

```bash
git clone https://github.com/souzamonteiro/maia-remote.git
cd maia-remote
./bin/maia-remote.sh wss://remote.maiaplatform.org/ws
```

On GNOME Wayland, select the entire monitor in the system picker. When control is enabled, approve the separate remote input prompt after the video starts. Ending the session closes the input helper. Reconnect if you declined control.

The launcher uses the checkout's `desktop/`, `client/` and `bin/linux/` files. Restart it after updating the checkout on each computer. Installing a Debian package updates the application launched from the menu or with `maia-remote-desktop`. Rebuild it with `npm --prefix desktop run build:linux` after changing the client. The signaling service and hosted web client have their own installer, `deploy/install.sh`.

### Windows

From a checkout, open `desktop/dist/windows/Maia Remote Setup 0.1.6.exe`. Run **Maia Remote Setup** to install the application with a Start menu entry and a desktop shortcut. Remove it from **Settings → Apps → Installed apps**. The separate portable executable does not install shortcuts.

To run from source with Node.js 22+, double-click `bin\maia-remote.bat`, or run from PowerShell / Command Prompt:

```powershell
.\bin\maia-remote.bat wss://remote.maiaplatform.org/ws
```

The launcher uses `bin\win32\maia-input-helper.exe` when present and automatically falls back to the zero-compile Win32 `SendInput` helper (`bin\win32\maia-input-helper.ps1`).

### macOS

**The 0.1.6 Mac packages are test builds without an Apple Developer ID signature or notarization.** If the archive opens but macOS refuses to run the application, keep Gatekeeper enabled. For development, use the source launcher below.

Double-click [verificar-macos.command](bin/verificar-macos.command) in a checkout to check all four archives, or run the following from the repository root to check a particular download:

```bash
./bin/verificar-macos.command "$HOME/Downloads/Maia Remote-0.1.6-arm64.dmg"
```

The check compares SHA-256 hashes, tests the archive and, if present, checks the signature of `/Applications/Maia Remote.app`. A 134-byte file is a Git LFS pointer. Use the [direct downloads](#downloads) or, with Git LFS installed, run `git lfs pull --include="desktop/dist/macos/*"`.

In `desktop/dist/macos/`, choose `Maia Remote-0.1.6-arm64.dmg` for Apple Silicon or `Maia Remote-0.1.6.dmg` for Intel. Open the DMG, drag **Maia Remote** to **Applications**, eject the disk image, and launch the installed app. Local builds may be unsigned. Verify the source and signature before granting screen or control access.

To build a local **Maia Remote.app**, quit any running development instance and double-click `bin/maia-remote-macos.command` in Finder. This requires Node.js 22+ with npm. It builds for the current architecture, bundles the public Maia server URL, and opens the app. For subsequent launches, open the app under `desktop/dist/local-mac/mac*/` directly. To use a different server, pass its WebSocket URL as the first argument to the command. An existing user profile server configuration takes precedence over the bundled default.

For development, launch Electron directly from the repository. When using an integrated terminal, check the application named in the macOS permission dialog before granting access.

```bash
./bin/maia-remote.sh wss://remote.maiaplatform.org/ws
```

Enable **Screen Recording** and **Accessibility** permissions in **System Settings → Privacy & Security** so remote viewing and mouse/keyboard control work.

### Trusted computers, transfers and sleep prevention

Both the desktop app and the web interface (over HTTPS or `localhost`) generate a persistent Ed25519 cryptographic identity so hosts can verify and trust controllers. On the computer sharing its screen, check **Trust this verified device for future sessions** and accept the connection. After disconnecting, check the saved names under your address. Trust is directional. To reverse roles between two desktop machines, repeat on the other computer.

Enable **Allow unattended access for trusted devices** on the host only if you want Maia to approve future requests automatically. Requests for additional permissions require confirmation. The operating system can still ask for screen recording or input access. **Clear trusted devices** removes all saved controllers and turns off automatic approval.

To send or receive text and files, request transfers before connecting and grant them on the host. After the channel opens, either side can click **Send Clipboard** to send the current clipboard text once, or **Send File** to choose one file up to 256 MiB. Controllers (desktop and web) can also click **Receive File** to browse folders on the remote host and download files directly. A received text message replaces the local clipboard. The sender waits for confirmation from the receiver. Older peers may receive text without confirming it.

Enable **Automatically send newly copied text** (available in both desktop and web sessions) on each sending machine for this session only. It skips the initial clipboard contents and sends changed, nonempty text, including potentially sensitive text copied from other apps. Leave it off when copying secrets. Paste using the destination OS shortcut.

While Maia Remote Desktop is running on Linux, macOS, or Windows, it automatically blocks display and system sleep so the machine remains reachable for remote sessions. Web sessions also request a browser Screen Wake Lock while active.

On Linux hosts, Interactive is the default. It limits capture to 1280 × 720 at up to 60 fps and allows up to 12 Mbps. For finer text at the original resolution, select Balanced or Office before accepting the connection. Balanced and Smooth favor motion when resources are limited. Office prioritizes sharp text. During movement, the host shows capture → outbound frames per second when both are available, plus any WebRTC quality limit such as CPU or bandwidth. Static screens can produce very few frames.

On macOS, the desktop viewer requests immediate playout of complete WebRTC frames and prefers H.264 when both endpoints support it. Other formats remain available. A smaller playback buffer can trade smoothness for responsiveness on unstable networks. The session bar shows the negotiated codec and any new packet loss during each measurement interval.

The macOS desktop viewer defaults to **Low-latency display**. On supported Electron clients this mode draws the latest decoded frame directly and falls back to the video player if startup fails. Uncheck the option before connecting to compare playback modes. Browser playback stays unchanged. The session bar reports round-trip time (RTT), average time in the receiver jitter buffer and average decoding time per frame. These measurements exclude final screen presentation.

### Pre-Configuring a Default Server URL (1-Click Launch)

Packaged apps connect to `wss://remote.maiaplatform.org/ws` by default. For self-hosted deployments, set the server override before first launch. The Linux Debian package installs the launcher in the applications menu.

To regenerate the platform icons from `client/images/maia-remote.svg` on Linux x64, install Inkscape and ImageMagick, run `npm --prefix desktop ci`, then `bash desktop/scripts/icons.sh`.


To avoid typing the server URL every time:

- **Repository launchers (`bin/maia-remote.sh` / `bin/maia-remote.bat`):** copy `bin/server.conf.example` to `bin/server.conf` and set:
  ```dotenv
  MAIA_REMOTE_SERVER=wss://remote.maiaplatform.org/ws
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

To run a local two-peer regression test on Linux with Xvfb and xauth installed, first install both projects' dependencies, then run:

```bash
npm --prefix desktop ci
node --test desktop/test/*.test.js
bash desktop/test/session-e2e.sh
```

The test uses two temporary Electron profiles, a synthetic video stream and two independent X displays to verify trust, reconnection, bidirectional text and files, and a session without transfer permission.

### Step 4 — Build Desktop Installers (`.deb` and `.AppImage`)

```bash
npm --prefix desktop install
npm --prefix desktop run build:linux
```

Local builds replace the tracked Linux packages in `desktop/dist/`. Review binary changes before committing and refresh `SHA256SUMS.txt` when updating the distribution. For a full update, download all three artifacts from the same Release Installers workflow run. Keep Linux packages in `desktop/dist/`, Windows executables in `desktop/dist/windows/` and Mac packages in `desktop/dist/macos/`. The `ci/` directory is ignored by Git. After staging the packages, checksums and README, run `bash desktop/scripts/check-distribution.sh` on Linux with Git LFS to check all eight downloads before committing.
- `desktop/dist/maia-remote-desktop_0.1.6_amd64.deb`
- `desktop/dist/Maia Remote-0.1.6.AppImage`

To install or reinstall the freshly built `.deb` on this machine:

```bash
sudo apt install --reinstall ./desktop/dist/maia-remote-desktop_0.1.6_amd64.deb
```

Multi-OS installers (Linux, Windows, macOS) are also built automatically by `.github/workflows/release.yml` when pushing a version tag (`v*`), and native helpers are rebuilt by `.github/workflows/build-native-bin.yml`.

---

## Troubleshooting

- **Ubuntu shows a crash report when opening Maia Remote from the applications menu.** If `journalctl -b -g setuid_sandbox_host` shows a sandbox configuration error, reinstall the updated DEB from the repository root with `sudo apt install --reinstall ./desktop/dist/maia-remote-desktop_0.1.6_amd64.deb`. On Ubuntu 24.04 the installer loads an AppArmor profile for `/opt/Maia Remote/maia-remote-desktop`. Test the menu entry with `gtk-launch maia-remote-desktop`. Keep the Chromium sandbox and system-wide AppArmor settings enabled.

- **Server connects, screen shares, but mouse/keyboard do not respond on Linux:**
  - Verify `bin/linux/maia-input-helper-x11` and `bin/linux/maia-input-helper-wayland` are executable (`chmod +x bin/linux/*`).
  - On Wayland, confirm you accepted the OS RemoteDesktop permission prompt.
- **Desktop app connects to `127.0.0.1:3091` instead of your remote server:**
  - Pass `--server=wss://remote.maiaplatform.org/ws`, set `MAIA_REMOTE_SERVER`, or configure `bin/server.conf` / `~/.config/maia-remote-desktop/server.conf`.
- **WebRTC fails across corporate networks / strict NATs:**
  - Configure a `coturn` TURN server and set `ICE_SERVERS` in `/etc/maia-remote/remote.env` (see [`deploy/README.md`](deploy/README.md)).

---

## License

Apache License 2.0 — see [LICENSE](LICENSE).
