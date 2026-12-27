# Maia Remote Native Input Helpers (`native/`)

Each OS / display server has a small, standalone C++17 binary that reads line-based commands from `stdin` and injects OS-level mouse and keyboard events.

> **Client machines do not need to compile these helpers.** Prebuilt Linux binaries (`x11` and `wayland`) and zero-compile OS fallbacks (`.ps1` on Windows, `.jxa` on macOS) are committed directly in [`bin/`](../bin/README.md).

## Build Commands (Maintainers)

### Linux (X11 and Wayland)

```bash
sudo apt-get update
sudo apt-get install -y g++ libx11-dev libxtst-dev libei-dev libsystemd-dev

# Build both helpers into bin/linux/
make native-linux
```

Or manually:

```bash
mkdir -p bin/linux
g++ -O2 -std=c++17 native/linux/input_helper_x11.cpp -lX11 -lXtst -o bin/linux/maia-input-helper-x11
g++ -O2 -std=c++17 native/linux/input_helper_wayland.cpp -lei -lsystemd -o bin/linux/maia-input-helper-wayland
strip bin/linux/maia-input-helper-x11 bin/linux/maia-input-helper-wayland
chmod 0755 bin/linux/maia-input-helper-x11 bin/linux/maia-input-helper-wayland
```

### macOS (CoreGraphics)

```bash
make native-macos
```

### Windows (Win32 `SendInput`)

With MSVC (on Windows):

```powershell
mkdir -Force bin\win32
cl /EHsc /O2 /std:c++17 native\windows\input_helper.cpp user32.lib /Fe:bin\win32\maia-input-helper.exe
```

Or cross-compiling on Linux with MinGW-w64:

```bash
sudo apt-get install -y mingw-w64
make native-win
```
