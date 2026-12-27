# Prebuilt Binaries & 1-Click Client Launchers (`bin/`)

This directory is tracked in Git so client machines can **download and run Maia Remote immediately without compiling any C++ code**.

## Contents

- `maia-remote.sh` — 1-click launcher for **Linux** and **macOS** (desktop client by default, or `--server` for signaling server).
- `maia-remote.bat` / `maia-remote.ps1` — 1-click launcher for **Windows** (double-click `maia-remote.bat`).
- `server.conf.example` — Optional template: copy to `bin/server.conf` with your `MAIA_REMOTE_SERVER=wss://...` URL so users launch with zero arguments.
- `linux/` — Prebuilt Linux x86_64 native input helpers committed to Git:
  - `maia-input-helper-x11` (X11 / XTest)
  - `maia-input-helper-wayland` (Wayland `xdg-desktop-portal` + `libei`)
- `win32/` — Prebuilt static Windows x86_64 native input helper (`maia-input-helper.exe`) plus zero-compile Win32 `SendInput` fallback (`maia-input-helper.ps1`).
- `darwin/` — Prebuilt macOS Universal (`arm64` + `x86_64`) native input helper (`maia-input-helper`) plus zero-compile CoreGraphics JXA fallback (`maia-input-helper.jxa`).

## Quick Start on Client Machines (No Compilation)

### Linux & macOS

```bash
./bin/maia-remote.sh wss://your-server.example.com/ws
```

### Windows

Double-click `bin\maia-remote.bat`, or run:

```powershell
.\bin\maia-remote.bat wss://your-server.example.com/ws
```

### Starting the Signaling Server Locally

```bash
./bin/maia-remote.sh --server
```

## Refreshing Prebuilt Native Binaries

- **Locally on Linux:** install `libx11-dev libxtst-dev libei-dev libsystemd-dev` and run `make native-linux`.
- **All platforms via CI:** trigger the **Build Prebuilt Native Binaries (`bin/`)** workflow (`.github/workflows/build-native-bin.yml`) in GitHub Actions to compile Linux (X11 + Wayland), Windows (`.exe`), and macOS (Universal `arm64` + `x86_64`) and commit them to `bin/`.
