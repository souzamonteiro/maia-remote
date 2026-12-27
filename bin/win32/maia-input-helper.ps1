# Maia Remote - Zero-compile native Windows input helper (Win32 SendInput via .NET P/Invoke)
# Used automatically by desktop/src/input-bridge.js when bin/win32/maia-input-helper.exe is not present.
$ErrorActionPreference = 'Stop'

$code = @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;

public static class MaiaWinInputHelper {
  private const uint INPUT_MOUSE = 0;
  private const uint INPUT_KEYBOARD = 1;
  private const uint MOUSEEVENTF_MOVE = 0x0001;
  private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  private const uint MOUSEEVENTF_LEFTUP = 0x0004;
  private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
  private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
  private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
  private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
  private const uint MOUSEEVENTF_WHEEL = 0x0800;
  private const uint MOUSEEVENTF_HWHEEL = 0x1000;
  private const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
  private const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
  private const uint KEYEVENTF_KEYUP = 0x0002;

  [StructLayout(LayoutKind.Sequential)]
  private struct MOUSEINPUT {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint dwFlags;
    public uint time;
    public UIntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct KEYBDINPUT {
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public UIntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct HARDWAREINPUT {
    public uint uMsg;
    public ushort wParamL;
    public ushort wParamH;
  }

  [StructLayout(LayoutKind.Explicit)]
  private struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public HARDWAREINPUT hi;
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct INPUT {
    public uint type;
    public InputUnion U;
  }

  [DllImport("user32.dll", SetLastError = true)]
  private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  private static readonly HashSet<ushort> PressedKeys = new HashSet<ushort>();

  private static readonly Dictionary<string, ushort> KeyTable = new Dictionary<string, ushort> {
    {"Enter", 0x0D}, {"NumpadEnter", 0x0D}, {"Escape", 0x1B}, {"Backspace", 0x08},
    {"Tab", 0x09}, {"Space", 0x20},
    {"ShiftLeft", 0xA0}, {"ShiftRight", 0xA1},
    {"ControlLeft", 0xA2}, {"ControlRight", 0xA3},
    {"AltLeft", 0xA4}, {"AltRight", 0xA5},
    {"MetaLeft", 0x5B}, {"MetaRight", 0x5C},
    {"ArrowUp", 0x26}, {"ArrowDown", 0x28}, {"ArrowLeft", 0x25}, {"ArrowRight", 0x27},
    {"Delete", 0x2E}, {"Home", 0x24}, {"End", 0x23}, {"PageUp", 0x21}, {"PageDown", 0x22},
    {"F1", 0x70}, {"F2", 0x71}, {"F3", 0x72}, {"F4", 0x73}, {"F5", 0x74}, {"F6", 0x75},
    {"F7", 0x76}, {"F8", 0x77}, {"F9", 0x78}, {"F10", 0x79}, {"F11", 0x7A}, {"F12", 0x7B},
    {"Comma", 0xBC}, {"Period", 0xBE}, {"Slash", 0xBF}, {"Minus", 0xBD}, {"Equal", 0xBB},
    {"Semicolon", 0xBA}, {"Quote", 0xDE}, {"BracketLeft", 0xDB}, {"BracketRight", 0xDD},
    {"Backslash", 0xDC}, {"Backquote", 0xC0}, {"IntlBackslash", 0xE2}, {"IntlRo", 0xC1},
    {"CapsLock", 0x14}, {"NumLock", 0x90}, {"ScrollLock", 0x91},
    {"Insert", 0x2D}, {"PrintScreen", 0x2C}, {"Pause", 0x13},
    {"Numpad0", 0x60}, {"Numpad1", 0x61}, {"Numpad2", 0x62}, {"Numpad3", 0x63},
    {"Numpad4", 0x64}, {"Numpad5", 0x65}, {"Numpad6", 0x66}, {"Numpad7", 0x67},
    {"Numpad8", 0x68}, {"Numpad9", 0x69}, {"NumpadAdd", 0x6B}, {"NumpadSubtract", 0x6D},
    {"NumpadMultiply", 0x6A}, {"NumpadDivide", 0x6F}, {"NumpadDecimal", 0x6E}
  };

  private static double Clamp01(double v) {
    return Math.Max(0.0, Math.Min(1.0, v));
  }

  private static int ToAbs(double norm) {
    return (int)Math.Round(Clamp01(norm) * 65535.0);
  }

  private static void SendOne(INPUT inp) {
    SendInput(1, new INPUT[] { inp }, Marshal.SizeOf(typeof(INPUT)));
  }

  private static void SendMouseMove(double nx, double ny) {
    var inp = new INPUT { type = INPUT_MOUSE };
    inp.U.mi.dx = ToAbs(nx);
    inp.U.mi.dy = ToAbs(ny);
    inp.U.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
    SendOne(inp);
  }

  private static void SendMouseButton(int button, bool down, double nx, double ny) {
    SendMouseMove(nx, ny);
    uint flag = 0;
    if (button == 0) flag = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP;
    else if (button == 1) flag = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
    else if (button == 2) flag = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP;
    else return;
    var inp = new INPUT { type = INPUT_MOUSE };
    inp.U.mi.dwFlags = flag;
    SendOne(inp);
  }

  private static void SendWheel(int dx, int dy) {
    if (dy != 0) {
      var inp = new INPUT { type = INPUT_MOUSE };
      inp.U.mi.dwFlags = MOUSEEVENTF_WHEEL;
      inp.U.mi.mouseData = unchecked((uint)(-dy));
      SendOne(inp);
    }
    if (dx != 0) {
      var inp = new INPUT { type = INPUT_MOUSE };
      inp.U.mi.dwFlags = MOUSEEVENTF_HWHEEL;
      inp.U.mi.mouseData = unchecked((uint)dx);
      SendOne(inp);
    }
  }

  private static ushort MapDomCode(string code) {
    if (code.Length == 4 && code.StartsWith("Key")) {
      char c = code[3];
      if (c >= 'A' && c <= 'Z') return (ushort)c;
    }
    if (code.Length == 6 && code.StartsWith("Digit")) {
      char c = code[5];
      if (c >= '0' && c <= '9') return (ushort)c;
    }
    ushort vk;
    return KeyTable.TryGetValue(code, out vk) ? vk : (ushort)0;
  }

  private static void SendKey(ushort vk, bool down) {
    if (vk == 0) return;
    var inp = new INPUT { type = INPUT_KEYBOARD };
    inp.U.ki.wVk = vk;
    inp.U.ki.dwFlags = down ? 0u : KEYEVENTF_KEYUP;
    SendOne(inp);
    if (down) PressedKeys.Add(vk);
    else PressedKeys.Remove(vk);
  }

  private static void ReleaseAllKeys() {
    foreach (ushort vk in PressedKeys) {
      var inp = new INPUT { type = INPUT_KEYBOARD };
      inp.U.ki.wVk = vk;
      inp.U.ki.dwFlags = KEYEVENTF_KEYUP;
      SendOne(inp);
    }
    PressedKeys.Clear();
  }

  public static void Run() {
    var inv = CultureInfo.InvariantCulture;
    try {
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        var parts = line.Trim().Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0) continue;
        string op = parts[0];
        if (op == "M" && parts.Length >= 3) {
          double nx, ny;
          if (double.TryParse(parts[1], NumberStyles.Float, inv, out nx) &&
              double.TryParse(parts[2], NumberStyles.Float, inv, out ny)) {
            SendMouseMove(nx, ny);
          }
        } else if ((op == "D" || op == "U") && parts.Length >= 4) {
          int btn; double nx, ny;
          if (int.TryParse(parts[1], out btn) &&
              double.TryParse(parts[2], NumberStyles.Float, inv, out nx) &&
              double.TryParse(parts[3], NumberStyles.Float, inv, out ny)) {
            SendMouseButton(btn, op == "D", nx, ny);
          }
        } else if (op == "W" && parts.Length >= 3) {
          int dx, dy;
          if (int.TryParse(parts[1], out dx) && int.TryParse(parts[2], out dy)) {
            SendWheel(dx, dy);
          }
        } else if (op == "K" && parts.Length >= 3) {
          int down;
          if (int.TryParse(parts[2], out down)) {
            SendKey(MapDomCode(parts[1]), down != 0);
          }
        } else if (op == "R") {
          ReleaseAllKeys();
        }
      }
    } finally {
      ReleaseAllKeys();
    }
  }
}
'@

Add-Type -TypeDefinition $code -Language CSharp
[MaiaWinInputHelper]::Run()
