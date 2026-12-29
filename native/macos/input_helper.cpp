#include <ApplicationServices/ApplicationServices.h>
#include <CoreGraphics/CoreGraphics.h>

#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>

namespace {

std::unordered_set<CGKeyCode> g_pressedKeys;

double clamp01(double v) {
  return std::max(0.0, std::min(1.0, v));
}

CGPoint toScreenPoint(double nx, double ny) {
  CGRect bounds = CGDisplayBounds(CGMainDisplayID());
  return CGPointMake(
      bounds.origin.x + clamp01(nx) * bounds.size.width,
      bounds.origin.y + clamp01(ny) * bounds.size.height);
}

bool held[3] = {};
double lastX = 0, lastY = 0;

void sendMouseMove(double nx, double ny) {
  lastX = nx;
  lastY = ny;
  CGEventType type = kCGEventMouseMoved;
  CGMouseButton button = kCGMouseButtonLeft;
  if (held[0]) {
    type = kCGEventLeftMouseDragged;
  } else if (held[2]) {
    type = kCGEventRightMouseDragged;
    button = kCGMouseButtonRight;
  } else if (held[1]) {
    type = kCGEventOtherMouseDragged;
    button = kCGMouseButtonCenter;
  }
  CGPoint pt = toScreenPoint(nx, ny);
  CGEventRef ev = CGEventCreateMouseEvent(nullptr, type, pt, button);
  if (ev) {
    CGEventPost(kCGHIDEventTap, ev);
    CFRelease(ev);
  }
}

void sendMouseButton(int button, bool down, double nx, double ny) {
  CGPoint pt = toScreenPoint(nx, ny);
  CGEventType type = kCGEventLeftMouseDown;
  CGMouseButton cgBtn = kCGMouseButtonLeft;
  if (button == 0) {
    type = down ? kCGEventLeftMouseDown : kCGEventLeftMouseUp;
    cgBtn = kCGMouseButtonLeft;
  } else if (button == 2) {
    type = down ? kCGEventRightMouseDown : kCGEventRightMouseUp;
    cgBtn = kCGMouseButtonRight;
  } else if (button == 1) {
    type = down ? kCGEventOtherMouseDown : kCGEventOtherMouseUp;
    cgBtn = kCGMouseButtonCenter;
  } else {
    return;
  }
  CGEventRef ev = CGEventCreateMouseEvent(nullptr, type, pt, cgBtn);
  if (ev) {
    held[button] = down;
    lastX = nx;
    lastY = ny;
    CGEventPost(kCGHIDEventTap, ev);
    CFRelease(ev);
  }
}

void sendWheel(int dx, int dy) {
  CGEventRef ev = CGEventCreateScrollWheelEvent(
      nullptr, kCGScrollEventUnitPixel, 2, static_cast<int32_t>(-dy), static_cast<int32_t>(-dx));
  if (ev) {
    CGEventPost(kCGHIDEventTap, ev);
    CFRelease(ev);
  }
}

CGKeyCode mapDomCodeToMac(const std::string& code) {
  static const std::unordered_map<std::string, CGKeyCode> table = {
    {"KeyA", 0}, {"KeyS", 1}, {"KeyD", 2}, {"KeyF", 3}, {"KeyH", 4}, {"KeyG", 5},
    {"KeyZ", 6}, {"KeyX", 7}, {"KeyC", 8}, {"KeyV", 9}, {"KeyB", 11}, {"KeyQ", 12},
    {"KeyW", 13}, {"KeyE", 14}, {"KeyR", 15}, {"KeyY", 16}, {"KeyT", 17},
    {"Digit1", 18}, {"Digit2", 19}, {"Digit3", 20}, {"Digit4", 21}, {"Digit6", 22},
    {"Digit5", 23}, {"Equal", 24}, {"Digit9", 25}, {"Digit7", 26}, {"Minus", 27},
    {"Digit8", 28}, {"Digit0", 29}, {"BracketRight", 30}, {"KeyO", 31}, {"KeyU", 32},
    {"BracketLeft", 33}, {"KeyI", 34}, {"KeyP", 35}, {"Enter", 36}, {"KeyL", 37},
    {"KeyJ", 38}, {"Quote", 39}, {"KeyK", 40}, {"Semicolon", 41}, {"Backslash", 42},
    {"Comma", 43}, {"Slash", 44}, {"KeyN", 45}, {"KeyM", 46}, {"Period", 47},
    {"Tab", 48}, {"Space", 49}, {"Backquote", 50}, {"Backspace", 51}, {"Escape", 53},
    {"MetaRight", 54}, {"MetaLeft", 55}, {"ShiftLeft", 56}, {"AltLeft", 58},
    {"ControlLeft", 59}, {"ShiftRight", 60}, {"AltRight", 61}, {"ControlRight", 62},
    {"F1", 122}, {"F2", 120}, {"F3", 99}, {"F4", 118}, {"F5", 96}, {"F6", 97},
    {"F7", 98}, {"F8", 100}, {"F9", 101}, {"F10", 109}, {"F11", 103}, {"F12", 111},
    {"Home", 115}, {"PageUp", 116}, {"Delete", 117}, {"End", 119}, {"PageDown", 121},
    {"ArrowLeft", 123}, {"ArrowRight", 124}, {"ArrowDown", 125}, {"ArrowUp", 126},
    {"CapsLock", 57}, {"IntlBackslash", 10}, {"NumpadEnter", 76},
    {"Numpad0", 82}, {"Numpad1", 83}, {"Numpad2", 84}, {"Numpad3", 85},
    {"Numpad4", 86}, {"Numpad5", 87}, {"Numpad6", 88}, {"Numpad7", 89},
    {"Numpad8", 91}, {"Numpad9", 92}, {"NumpadDecimal", 65},
    {"NumpadMultiply", 67}, {"NumpadAdd", 69}, {"NumpadDivide", 75}, {"NumpadSubtract", 78}
  };
  auto it = table.find(code);
  return it != table.end() ? it->second : 0xFFFF;
}

void sendKey(CGKeyCode keyCode, bool down) {
  if (keyCode == 0xFFFF) return;
  CGEventRef ev = CGEventCreateKeyboardEvent(nullptr, keyCode, down);
  if (ev) {
    CGEventPost(kCGHIDEventTap, ev);
    CFRelease(ev);
  }
  if (down) g_pressedKeys.insert(keyCode);
  else g_pressedKeys.erase(keyCode);
}

void releaseAll() {
  for (int i = 0; i < 3; ++i) {
    if (held[i]) sendMouseButton(i, false, lastX, lastY);
  }
  for (CGKeyCode keyCode : g_pressedKeys) {
    CGEventRef ev = CGEventCreateKeyboardEvent(nullptr, keyCode, false);
    if (ev) {
      CGEventPost(kCGHIDEventTap, ev);
      CFRelease(ev);
    }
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
      if (iss >> code >> down) sendKey(mapDomCodeToMac(code), down != 0);
    } else if (op == 'R') {
      releaseAll();
    }
  }
  releaseAll();
  return 0;
}
