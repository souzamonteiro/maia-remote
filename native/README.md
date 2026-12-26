# Maia Remote Native Input Helpers

Each OS/display server has a small, standalone C++17 binary that reads line-based commands from `stdin` and injects OS-level mouse and keyboard events.

## Build Commands

### Linux (X11 and Wayland — separate executables)
```bash
sudo apt-get install -y libx11-dev libxtst-dev libei-dev libsystemd-dev
mkdir -p native/bin/linux

# X11 (XTest)
g++ -O2 -std=c++17 native/linux/input_helper_x11.cpp -lX11 -lXtst -o native/bin/linux/maia-input-helper-x11

# Wayland (xdg-desktop-portal RemoteDesktop + libei)
g++ -O2 -std=c++17 native/linux/input_helper_wayland.cpp -lei -lsystemd -o native/bin/linux/maia-input-helper-wayland
```

### macOS (CoreGraphics)
```bash
mkdir -p native/bin/darwin
clang++ -O2 -std=c++17 native/macos/input_helper.cpp -framework ApplicationServices -framework CoreGraphics -o native/bin/darwin/maia-input-helper
```

### Windows (Win32 SendInput)
```powershell
mkdir -Force native\bin\win32
cl /EHsc /O2 /std:c++17 native\windows\input_helper.cpp user32.lib /Fe:native\bin\win32\maia-input-helper.exe
```
Or with MinGW-w64:
```bash
mkdir -p native/bin/win32
x86_64-w64-mingw32-g++ -O2 -std=c++17 native/windows/input_helper.cpp -luser32 -static -o native/bin/win32/maia-input-helper.exe
```
