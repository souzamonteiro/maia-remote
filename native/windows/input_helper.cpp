#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>

namespace {

std::unordered_set<WORD> g_pressedKeys;

double clamp01(double v) {
  return std::max(0.0, std::min(1.0, v));
}

LONG toAbsoluteCoord(double norm) {
  return static_cast<LONG>(clamp01(norm) * 65535.0);
}

void sendMouseMove(double nx, double ny) {
  INPUT input{};
  input.type = INPUT_MOUSE;
  input.mi.dx = toAbsoluteCoord(nx);
  input.mi.dy = toAbsoluteCoord(ny);
  input.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
  SendInput(1, &input, sizeof(INPUT));
}

void sendMouseButton(int button, bool down, double nx, double ny) {
  sendMouseMove(nx, ny);
  INPUT input{};
  input.type = INPUT_MOUSE;
  if (button == 0) input.mi.dwFlags = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP;
  else if (button == 1) input.mi.dwFlags = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
  else if (button == 2) input.mi.dwFlags = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP;
  else return;
  SendInput(1, &input, sizeof(INPUT));
}

void sendWheel(int dx, int dy) {
  if (dy != 0) {
    INPUT input{};
    input.type = INPUT_MOUSE;
    input.mi.dwFlags = MOUSEEVENTF_WHEEL;
    input.mi.mouseData = static_cast<DWORD>(-dy);
    SendInput(1, &input, sizeof(INPUT));
  }
  if (dx != 0) {
    INPUT input{};
    input.type = INPUT_MOUSE;
    input.mi.dwFlags = MOUSEEVENTF_HWHEEL;
    input.mi.mouseData = static_cast<DWORD>(dx);
    SendInput(1, &input, sizeof(INPUT));
  }
}

WORD mapDomCodeToVk(const std::string& code) {
  if (code.size() == 4 && code.rfind("Key", 0) == 0) {
    char c = code[3];
    if (c >= 'A' && c <= 'Z') return static_cast<WORD>(c);
  }
  if (code.size() == 6 && code.rfind("Digit", 0) == 0) {
    char c = code[5];
    if (c >= '0' && c <= '9') return static_cast<WORD>(c);
  }
  static const std::unordered_map<std::string, WORD> table = {
    {"Enter", VK_RETURN}, {"NumpadEnter", VK_RETURN}, {"Escape", VK_ESCAPE},
    {"Backspace", VK_BACK}, {"Tab", VK_TAB}, {"Space", VK_SPACE},
    {"ShiftLeft", VK_LSHIFT}, {"ShiftRight", VK_RSHIFT},
    {"ControlLeft", VK_LCONTROL}, {"ControlRight", VK_RCONTROL},
    {"AltLeft", VK_LMENU}, {"AltRight", VK_RMENU},
    {"MetaLeft", VK_LWIN}, {"MetaRight", VK_RWIN},
    {"ArrowUp", VK_UP}, {"ArrowDown", VK_DOWN},
    {"ArrowLeft", VK_LEFT}, {"ArrowRight", VK_RIGHT},
    {"Delete", VK_DELETE}, {"Home", VK_HOME}, {"End", VK_END},
    {"PageUp", VK_PRIOR}, {"PageDown", VK_NEXT},
    {"F1", VK_F1}, {"F2", VK_F2}, {"F3", VK_F3}, {"F4", VK_F4},
    {"F5", VK_F5}, {"F6", VK_F6}, {"F7", VK_F7}, {"F8", VK_F8},
    {"F9", VK_F9}, {"F10", VK_F10}, {"F11", VK_F11}, {"F12", VK_F12},
    {"Comma", VK_OEM_COMMA}, {"Period", VK_OEM_PERIOD}, {"Slash", VK_OEM_2},
    {"Minus", VK_OEM_MINUS}, {"Equal", VK_OEM_PLUS}, {"Semicolon", VK_OEM_1},
    {"Quote", VK_OEM_7}, {"BracketLeft", VK_OEM_4}, {"BracketRight", VK_OEM_6},
    {"Backslash", VK_OEM_5}, {"Backquote", VK_OEM_3},
    {"IntlBackslash", VK_OEM_102}, {"IntlRo", 0xC1},
    {"CapsLock", VK_CAPITAL}, {"NumLock", VK_NUMLOCK}, {"ScrollLock", VK_SCROLL},
    {"Insert", VK_INSERT}, {"PrintScreen", VK_SNAPSHOT}, {"Pause", VK_PAUSE},
    {"Numpad0", VK_NUMPAD0}, {"Numpad1", VK_NUMPAD1}, {"Numpad2", VK_NUMPAD2},
    {"Numpad3", VK_NUMPAD3}, {"Numpad4", VK_NUMPAD4}, {"Numpad5", VK_NUMPAD5},
    {"Numpad6", VK_NUMPAD6}, {"Numpad7", VK_NUMPAD7}, {"Numpad8", VK_NUMPAD8},
    {"Numpad9", VK_NUMPAD9}, {"NumpadAdd", VK_ADD}, {"NumpadSubtract", VK_SUBTRACT},
    {"NumpadMultiply", VK_MULTIPLY}, {"NumpadDivide", VK_DIVIDE}, {"NumpadDecimal", VK_DECIMAL}
  };
  auto it = table.find(code);
  return it != table.end() ? it->second : 0;
}

void sendKey(WORD vk, bool down) {
  if (!vk) return;
  INPUT input{};
  input.type = INPUT_KEYBOARD;
  input.ki.wVk = vk;
  input.ki.dwFlags = down ? 0 : KEYEVENTF_KEYUP;
  SendInput(1, &input, sizeof(INPUT));
  if (down) g_pressedKeys.insert(vk);
  else g_pressedKeys.erase(vk);
}

void releaseAllKeys() {
  for (WORD vk : g_pressedKeys) {
    INPUT input{};
    input.type = INPUT_KEYBOARD;
    input.ki.wVk = vk;
    input.ki.dwFlags = KEYEVENTF_KEYUP;
    SendInput(1, &input, sizeof(INPUT));
  }
  g_pressedKeys.clear();
}

}  // namespace

int main() {
  std::ios::sync_with_stdio(false);
  std::string line;
  while (std::getline(std::cin, line)) {
    std::istringstream iss(line);
    char op = 0;
    if (!(iss >> op)) continue;
    if (op == 'M') {
      double nx = 0, ny = 0;
      if (iss >> nx >> ny) sendMouseMove(nx, ny);
    } else if (op == 'D' || op == 'U') {
      int btn = 0;
      double nx = 0, ny = 0;
      if (iss >> btn >> nx >> ny) sendMouseButton(btn, op == 'D', nx, ny);
    } else if (op == 'W') {
      int dx = 0, dy = 0;
      if (iss >> dx >> dy) sendWheel(dx, dy);
    } else if (op == 'K') {
      std::string code;
      int down = 0;
      if (iss >> code >> down) sendKey(mapDomCodeToVk(code), down != 0);
    } else if (op == 'R') {
      releaseAllKeys();
    }
  }
  releaseAllKeys();
  return 0;
}
