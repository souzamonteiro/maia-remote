# Prebuilt Binaries & 1-Click Client Launchers (`bin/`)

This directory is tracked in Git so client machines can **download and run Maia Remote immediately without compiling any C++ code**.

## Contents

- `maia-remote.sh` — 1-click launcher for **Linux** and **macOS** (client desktop by default, or `--server` for signaling server).
- `maia-remote.bat` / `maia-remote.ps1` — 1-click launcher for **Windows** (double-click `maia-remote.bat`).
- `server.conf.example` — Optional template: copy to `bin/server.conf` with your `MAIA_REMOTE_SERVER=wss://...` URL so users never have to type server parameters.
- `linux/` — Prebuilt Linux x86_64 native input helpers (`maia-input-helper-x11`, and `maia-input-helper-wayland` built by CI).
- `win32/` — Prebuilt Windows native input helper (`maia-input-helper.exe` built by CI) plus zero-compile Win32 `SendInput` fallback (`maia-input-helper.ps1`) that works out of the box on Windows 10/11.
- `darwin/` — Prebuilt macOS Universal native input helper (`maia-input-helper` built by CI) plus zero-compile CoreGraphics JXA fallback (`maia-input-helper.jxa`) that works out of the box on macOS without Xcode.

## Quick Start on Client Machines (No Compilation)

### Windows
Double-click `bin\maia-remote.bat`, or run:
```powershell
.\bin\maia-remote.bat wss://your-server.example.com/ws
```

### Linux & macOS
```bash
./bin/maia-remote.sh wss://your-server.example.com/ws
```

## Updating All Prebuilt Native Binaries

Run the **Build Prebuilt Native Binaries (`bin/`)** workflow in GitHub Actions (`.github/workflows/build-native-bin.yml`) whenever C++ code under `native/` changes. It compiles native binaries for Linux (X11 + Wayland), Windows (`.exe`), and macOS (Universal `arm64` + `x86_64`) and commits them back into `bin/`.
