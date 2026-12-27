#include <X11/Xlib.h>
#if __has_include(<X11/extensions/XTest.h>)
#include <X11/extensions/XTest.h>
#else
extern "C" {
int XTestFakeMotionEvent(Display* dpy, int screen, int x, int y, unsigned long delay);
int XTestFakeButtonEvent(Display* dpy, unsigned int button, int is_press, unsigned long delay);
int XTestFakeKeyEvent(Display* dpy, unsigned int keycode, int is_press, unsigned long delay);
}
#endif
#include <X11/keysym.h>

#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>

namespace {

Display* g_display = nullptr;
std::unordered_set<KeyCode> g_pressedKeys;

double clamp01(double v) {
  return std::max(0.0, std::min(1.0, v));
}

void sendMouseMove(double nx, double ny) {
  if (!g_display) return;
  int screen = DefaultScreen(g_display);
  int width = DisplayWidth(g_display, screen);
  int height = DisplayHeight(g_display, screen);
  int x = static_cast<int>(clamp01(nx) * width);
  int y = static_cast<int>(clamp01(ny) * height);
  XTestFakeMotionEvent(g_display, screen, x, y, CurrentTime);
  XFlush(g_display);
}

void sendMouseButton(int button, bool down, double nx, double ny) {
  if (!g_display) return;
  sendMouseMove(nx, ny);
  unsigned int xbtn = 1;
  if (button == 0) xbtn = 1;
  else if (button == 1) xbtn = 2;
  else if (button == 2) xbtn = 3;
  else return;
  XTestFakeButtonEvent(g_display, xbtn, down ? True : False, CurrentTime);
  XFlush(g_display);
}

void sendWheel(int dx, int dy) {
  if (!g_display) return;
  if (dy != 0) {
    unsigned int btn = dy < 0 ? 4 : 5;
    XTestFakeButtonEvent(g_display, btn, True, CurrentTime);
    XTestFakeButtonEvent(g_display, btn, False, CurrentTime);
  }
  if (dx != 0) {
    unsigned int btn = dx < 0 ? 6 : 7;
    XTestFakeButtonEvent(g_display, btn, True, CurrentTime);
    XTestFakeButtonEvent(g_display, btn, False, CurrentTime);
  }
  XFlush(g_display);
}

KeySym mapDomCodeToKeySym(const std::string& code) {
  if (code.size() == 4 && code.rfind("Key", 0) == 0) {
    char c = static_cast<char>(std::tolower(code[3]));
    if (c >= 'a' && c <= 'z') return static_cast<KeySym>(c);
  }
  if (code.size() == 6 && code.rfind("Digit", 0) == 0) {
    char c = code[5];
    if (c >= '0' && c <= '9') return static_cast<KeySym>(c);
  }
  static const std::unordered_map<std::string, KeySym> table = {
    {"Enter", XK_Return}, {"Escape", XK_Escape}, {"Backspace", XK_BackSpace},
    {"Tab", XK_Tab}, {"Space", XK_space},
    {"ShiftLeft", XK_Shift_L}, {"ShiftRight", XK_Shift_R},
    {"ControlLeft", XK_Control_L}, {"ControlRight", XK_Control_R},
    {"AltLeft", XK_Alt_L}, {"AltRight", XK_Alt_R},
    {"MetaLeft", XK_Super_L}, {"MetaRight", XK_Super_R},
    {"ArrowUp", XK_Up}, {"ArrowDown", XK_Down},
    {"ArrowLeft", XK_Left}, {"ArrowRight", XK_Right},
    {"Delete", XK_Delete}, {"Home", XK_Home}, {"End", XK_End},
    {"PageUp", XK_Page_Up}, {"PageDown", XK_Page_Down},
    {"F1", XK_F1}, {"F2", XK_F2}, {"F3", XK_F3}, {"F4", XK_F4},
    {"F5", XK_F5}, {"F6", XK_F6}, {"F7", XK_F7}, {"F8", XK_F8},
    {"F9", XK_F9}, {"F10", XK_F10}, {"F11", XK_F11}, {"F12", XK_F12},
    {"Comma", XK_comma}, {"Period", XK_period}, {"Slash", XK_slash},
    {"Minus", XK_minus}, {"Equal", XK_equal}, {"Semicolon", XK_semicolon},
    {"Quote", XK_apostrophe}, {"BracketLeft", XK_bracketleft}, {"BracketRight", XK_bracketright},
    {"Backslash", XK_backslash}, {"Backquote", XK_grave},
    {"IntlBackslash", XK_less}, {"CapsLock", XK_Caps_Lock}, {"Insert", XK_Insert},
    {"PrintScreen", XK_Print}, {"NumpadEnter", XK_KP_Enter},
    {"Numpad0", XK_KP_0}, {"Numpad1", XK_KP_1}, {"Numpad2", XK_KP_2}, {"Numpad3", XK_KP_3},
    {"Numpad4", XK_KP_4}, {"Numpad5", XK_KP_5}, {"Numpad6", XK_KP_6}, {"Numpad7", XK_KP_7},
    {"Numpad8", XK_KP_8}, {"Numpad9", XK_KP_9}, {"NumpadAdd", XK_KP_Add},
    {"NumpadSubtract", XK_KP_Subtract}, {"NumpadMultiply", XK_KP_Multiply},
    {"NumpadDivide", XK_KP_Divide}, {"NumpadDecimal", XK_KP_Decimal}
  };
  auto it = table.find(code);
  return it != table.end() ? it->second : NoSymbol;
}

void sendKey(const std::string& code, bool down) {
  if (!g_display) return;
  KeySym sym = mapDomCodeToKeySym(code);
  if (sym == NoSymbol) return;
  KeyCode kc = XKeysymToKeycode(g_display, sym);
  if (!kc) return;
  XTestFakeKeyEvent(g_display, kc, down ? True : False, CurrentTime);
  XFlush(g_display);
  if (down) g_pressedKeys.insert(kc);
  else g_pressedKeys.erase(kc);
}

void releaseAllKeys() {
  if (!g_display) return;
  for (KeyCode kc : g_pressedKeys) {
    XTestFakeKeyEvent(g_display, kc, False, CurrentTime);
  }
  XFlush(g_display);
  g_pressedKeys.clear();
}

}  // namespace

int main() {
  g_display = XOpenDisplay(nullptr);
  if (!g_display) {
    std::cerr << "Unable to open X11 display\n";
    return 1;
  }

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
      if (iss >> code >> down) sendKey(code, down != 0);
    } else if (op == 'R') {
      releaseAllKeys();
    }
  }

  releaseAllKeys();
  XCloseDisplay(g_display);
  return 0;
}
