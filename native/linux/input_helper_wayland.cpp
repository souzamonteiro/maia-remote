#include <libei-1.0/libei.h>
#include <linux/input-event-codes.h>
#include <poll.h>
#include <systemd/sd-bus.h>
#include <unistd.h>

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <iostream>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>

namespace {

std::unordered_set<uint32_t> g_pressedKeys;
struct ei* g_ei = nullptr;
struct ei_seat* g_seat = nullptr;
struct ei_device* g_pointerAbs = nullptr;
struct ei_device* g_pointerRel = nullptr;
struct ei_device* g_keyboard = nullptr;
uint32_t g_sequence = 0;

double clamp01(double v) {
  return std::max(0.0, std::min(1.0, v));
}

struct PortalContext {
  sd_bus* bus = nullptr;
  std::string responsePath;
  uint32_t responseCode = 999;
  bool gotResponse = false;
  std::string sessionHandle;
};

int onPortalResponse(sd_bus_message* m, void* userdata, sd_bus_error* /*err*/) {
  auto* ctx = static_cast<PortalContext*>(userdata);
  uint32_t code = 1;
  if (sd_bus_message_read(m, "u", &code) >= 0) {
    ctx->responseCode = code;
    ctx->gotResponse = true;
    if (sd_bus_message_enter_container(m, 'a', "{sv}") > 0) {
      while (sd_bus_message_enter_container(m, 'e', "sv") > 0) {
        const char* key = nullptr;
        if (sd_bus_message_read(m, "s", &key) > 0 && std::string(key) == "session_handle") {
          const char* val = nullptr;
          if (sd_bus_message_enter_container(m, 'v', "s") > 0) {
            if (sd_bus_message_read(m, "s", &val) > 0 && val) {
              ctx->sessionHandle = val;
            }
            sd_bus_message_exit_container(m);
          }
        } else {
          sd_bus_message_skip(m, "v");
        }
        sd_bus_message_exit_container(m);
      }
      sd_bus_message_exit_container(m);
    }
  }
  return 0;
}

bool waitPortalResponse(PortalContext& ctx, const std::string& reqPath) {
  ctx.gotResponse = false;
  ctx.responseCode = 999;
  sd_bus_slot* slot = nullptr;
  int r = sd_bus_match_signal(
      ctx.bus, &slot, "org.freedesktop.portal.Desktop", reqPath.c_str(),
      "org.freedesktop.portal.Request", "Response", onPortalResponse, &ctx);
  if (r < 0) return false;

  while (!ctx.gotResponse) {
    r = sd_bus_process(ctx.bus, nullptr);
    if (r < 0) break;
    if (r == 0) sd_bus_wait(ctx.bus, 100000);
  }
  sd_bus_slot_unref(slot);
  return ctx.gotResponse && ctx.responseCode == 0;
}

int connectPortalEis() {
  PortalContext ctx;
  if (sd_bus_open_user(&ctx.bus) < 0) {
    std::cerr << "Failed to open user D-Bus for Wayland RemoteDesktop portal\n";
    return -1;
  }

  sd_bus_error err = SD_BUS_ERROR_NULL;
  sd_bus_message* reply = nullptr;
  const char* reqPath = nullptr;

  // 1. CreateSession
  int r = sd_bus_call_method(
      ctx.bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
      "org.freedesktop.portal.RemoteDesktop", "CreateSession", &err, &reply,
      "a{sv}", 2,
      "handle_token", "s", "maia_remote_create",
      "session_handle_token", "s", "maia_remote_sess");
  if (r < 0 || sd_bus_message_read(reply, "o", &reqPath) < 0) {
    std::cerr << "RemoteDesktop.CreateSession failed: " << (err.message ? err.message : "") << "\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_unref(ctx.bus);
    return -1;
  }
  std::string createReq = reqPath;
  sd_bus_message_unref(reply);
  if (!waitPortalResponse(ctx, createReq) || ctx.sessionHandle.empty()) {
    std::cerr << "RemoteDesktop.CreateSession denied or cancelled\n";
    sd_bus_unref(ctx.bus);
    return -1;
  }

  // 2. SelectDevices (1 = keyboard, 2 = pointer -> 3)
  reply = nullptr;
  r = sd_bus_call_method(
      ctx.bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
      "org.freedesktop.portal.RemoteDesktop", "SelectDevices", &err, &reply,
      "oa{sv}", ctx.sessionHandle.c_str(), 2,
      "handle_token", "s", "maia_remote_devices",
      "types", "u", static_cast<uint32_t>(3));
  if (r < 0 || sd_bus_message_read(reply, "o", &reqPath) < 0) {
    std::cerr << "RemoteDesktop.SelectDevices failed\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_unref(ctx.bus);
    return -1;
  }
  std::string devReq = reqPath;
  sd_bus_message_unref(reply);
  if (!waitPortalResponse(ctx, devReq)) {
    std::cerr << "RemoteDesktop.SelectDevices rejected\n";
    sd_bus_unref(ctx.bus);
    return -1;
  }

  // 3. Start
  reply = nullptr;
  r = sd_bus_call_method(
      ctx.bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
      "org.freedesktop.portal.RemoteDesktop", "Start", &err, &reply,
      "osa{sv}", ctx.sessionHandle.c_str(), "", 1,
      "handle_token", "s", "maia_remote_start");
  if (r < 0 || sd_bus_message_read(reply, "o", &reqPath) < 0) {
    std::cerr << "RemoteDesktop.Start failed\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_unref(ctx.bus);
    return -1;
  }
  std::string startReq = reqPath;
  sd_bus_message_unref(reply);
  if (!waitPortalResponse(ctx, startReq)) {
    std::cerr << "RemoteDesktop.Start denied by user\n";
    sd_bus_unref(ctx.bus);
    return -1;
  }

  // 4. ConnectToEIS
  reply = nullptr;
  int eisFd = -1;
  r = sd_bus_call_method(
      ctx.bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
      "org.freedesktop.portal.RemoteDesktop", "ConnectToEIS", &err, &reply,
      "oa{sv}", ctx.sessionHandle.c_str(), 0);
  if (r < 0 || sd_bus_message_read(reply, "h", &eisFd) < 0) {
    std::cerr << "RemoteDesktop.ConnectToEIS failed: " << (err.message ? err.message : "") << "\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_unref(ctx.bus);
    return -1;
  }

  int dupFd = dup(eisFd);
  sd_bus_message_unref(reply);
  sd_bus_unref(ctx.bus);
  return dupFd;
}

void pumpEiEvents() {
  if (!g_ei) return;
  ei_dispatch(g_ei);
  while (struct ei_event* ev = ei_get_event(g_ei)) {
    switch (ei_event_get_type(ev)) {
      case EI_EVENT_SEAT_ADDED: {
        g_seat = ei_seat_ref(ei_event_get_seat(ev));
        ei_seat_bind_capabilities(
            g_seat, EI_DEVICE_CAP_POINTER, EI_DEVICE_CAP_POINTER_ABSOLUTE,
            EI_DEVICE_CAP_KEYBOARD, EI_DEVICE_CAP_BUTTON, EI_DEVICE_CAP_SCROLL, nullptr);
        break;
      }
      case EI_EVENT_DEVICE_ADDED: {
        struct ei_device* dev = ei_event_get_device(ev);
        if (ei_device_has_capability(dev, EI_DEVICE_CAP_POINTER_ABSOLUTE)) {
          g_pointerAbs = ei_device_ref(dev);
          ei_device_start_emulating(g_pointerAbs, ++g_sequence);
        }
        if (ei_device_has_capability(dev, EI_DEVICE_CAP_POINTER)) {
          g_pointerRel = ei_device_ref(dev);
          ei_device_start_emulating(g_pointerRel, ++g_sequence);
        }
        if (ei_device_has_capability(dev, EI_DEVICE_CAP_KEYBOARD)) {
          g_keyboard = ei_device_ref(dev);
          ei_device_start_emulating(g_keyboard, ++g_sequence);
        }
        break;
      }
      default:
        break;
    }
    ei_event_unref(ev);
  }
}

void waitForEiDevices(int timeoutMs = 1500) {
  if (!g_ei) return;
  int fd = ei_get_fd(g_ei);
  if (fd < 0) return;
  struct pollfd pfd{fd, POLLIN, 0};
  int elapsed = 0;
  while (elapsed < timeoutMs && (!g_pointerAbs || !g_keyboard)) {
    pumpEiEvents();
    if (g_pointerAbs && g_keyboard) break;
    int r = poll(&pfd, 1, 50);
    if (r > 0) {
      pumpEiEvents();
    }
    elapsed += 50;
  }
}
void sendMouseMove(double nx, double ny) {
  pumpEiEvents();
  if (!g_pointerAbs) return;
  uint64_t now = ei_now(g_ei);
  struct ei_region* region = ei_device_get_region(g_pointerAbs, 0);
  double x = clamp01(nx);
  double y = clamp01(ny);
  if (region) {
    x = ei_region_get_x(region) + x * ei_region_get_width(region);
    y = ei_region_get_y(region) + y * ei_region_get_height(region);
  }
  ei_device_pointer_motion_absolute(g_pointerAbs, x, y);
  ei_device_frame(g_pointerAbs, now);
}

void sendMouseButton(int button, bool down, double nx, double ny) {
  sendMouseMove(nx, ny);
  struct ei_device* dev = g_pointerAbs ? g_pointerAbs : g_pointerRel;
  if (!dev) return;
  uint32_t code = BTN_LEFT;
  if (button == 1) code = BTN_MIDDLE;
  else if (button == 2) code = BTN_RIGHT;
  ei_device_button_button(dev, code, down);
  ei_device_frame(dev, ei_now(g_ei));
}

void sendWheel(int dx, int dy) {
  pumpEiEvents();
  struct ei_device* dev = g_pointerAbs ? g_pointerAbs : g_pointerRel;
  if (!dev) return;
  ei_device_scroll_delta(dev, static_cast<double>(dx), static_cast<double>(dy));
  ei_device_frame(dev, ei_now(g_ei));
}

uint32_t mapDomCodeToEvdev(const std::string& code) {
  static const std::unordered_map<std::string, uint32_t> table = {
    {"KeyA", KEY_A}, {"KeyB", KEY_B}, {"KeyC", KEY_C}, {"KeyD", KEY_D}, {"KeyE", KEY_E},
    {"KeyF", KEY_F}, {"KeyG", KEY_G}, {"KeyH", KEY_H}, {"KeyI", KEY_I}, {"KeyJ", KEY_J},
    {"KeyK", KEY_K}, {"KeyL", KEY_L}, {"KeyM", KEY_M}, {"KeyN", KEY_N}, {"KeyO", KEY_O},
    {"KeyP", KEY_P}, {"KeyQ", KEY_Q}, {"KeyR", KEY_R}, {"KeyS", KEY_S}, {"KeyT", KEY_T},
    {"KeyU", KEY_U}, {"KeyV", KEY_V}, {"KeyW", KEY_W}, {"KeyX", KEY_X}, {"KeyY", KEY_Y},
    {"KeyZ", KEY_Z},
    {"Digit0", KEY_0}, {"Digit1", KEY_1}, {"Digit2", KEY_2}, {"Digit3", KEY_3}, {"Digit4", KEY_4},
    {"Digit5", KEY_5}, {"Digit6", KEY_6}, {"Digit7", KEY_7}, {"Digit8", KEY_8}, {"Digit9", KEY_9},
    {"Enter", KEY_ENTER}, {"Escape", KEY_ESC}, {"Backspace", KEY_BACKSPACE},
    {"Tab", KEY_TAB}, {"Space", KEY_SPACE},
    {"ShiftLeft", KEY_LEFTSHIFT}, {"ShiftRight", KEY_RIGHTSHIFT},
    {"ControlLeft", KEY_LEFTCTRL}, {"ControlRight", KEY_RIGHTCTRL},
    {"AltLeft", KEY_LEFTALT}, {"AltRight", KEY_RIGHTALT},
    {"MetaLeft", KEY_LEFTMETA}, {"MetaRight", KEY_RIGHTMETA},
    {"ArrowUp", KEY_UP}, {"ArrowDown", KEY_DOWN}, {"ArrowLeft", KEY_LEFT}, {"ArrowRight", KEY_RIGHT},
    {"Delete", KEY_DELETE}, {"Home", KEY_HOME}, {"End", KEY_END},
    {"PageUp", KEY_PAGEUP}, {"PageDown", KEY_PAGEDOWN},
    {"F1", KEY_F1}, {"F2", KEY_F2}, {"F3", KEY_F3}, {"F4", KEY_F4},
    {"F5", KEY_F5}, {"F6", KEY_F6}, {"F7", KEY_F7}, {"F8", KEY_F8},
    {"F9", KEY_F9}, {"F10", KEY_F10}, {"F11", KEY_F11}, {"F12", KEY_F12},
    {"Comma", KEY_COMMA}, {"Period", KEY_DOT}, {"Slash", KEY_SLASH},
    {"Minus", KEY_MINUS}, {"Equal", KEY_EQUAL}, {"Semicolon", KEY_SEMICOLON},
    {"Quote", KEY_APOSTROPHE}, {"BracketLeft", KEY_LEFTBRACE}, {"BracketRight", KEY_RIGHTBRACE},
    {"Backslash", KEY_BACKSLASH}, {"Backquote", KEY_GRAVE},
    {"IntlBackslash", KEY_102ND}, {"IntlRo", KEY_RO},
    {"CapsLock", KEY_CAPSLOCK}, {"NumLock", KEY_NUMLOCK}, {"Insert", KEY_INSERT},
    {"PrintScreen", KEY_SYSRQ}, {"NumpadEnter", KEY_KPENTER},
    {"Numpad0", KEY_KP0}, {"Numpad1", KEY_KP1}, {"Numpad2", KEY_KP2}, {"Numpad3", KEY_KP3},
    {"Numpad4", KEY_KP4}, {"Numpad5", KEY_KP5}, {"Numpad6", KEY_KP6}, {"Numpad7", KEY_KP7},
    {"Numpad8", KEY_KP8}, {"Numpad9", KEY_KP9}, {"NumpadAdd", KEY_KPPLUS},
    {"NumpadSubtract", KEY_KPMINUS}, {"NumpadMultiply", KEY_KPASTERISK},
    {"NumpadDivide", KEY_KPSLASH}, {"NumpadDecimal", KEY_KPDOT}
  };
  auto it = table.find(code);
  return it != table.end() ? it->second : 0;
}

void sendKey(const std::string& code, bool down) {
  pumpEiEvents();
  if (!g_keyboard) return;
  uint32_t kc = mapDomCodeToEvdev(code);
  if (!kc) return;
  ei_device_keyboard_key(g_keyboard, kc, down);
  ei_device_frame(g_keyboard, ei_now(g_ei));
  if (down) g_pressedKeys.insert(kc);
  else g_pressedKeys.erase(kc);
}

void releaseAllKeys() {
  if (!g_keyboard) return;
  for (uint32_t kc : g_pressedKeys) {
    ei_device_keyboard_key(g_keyboard, kc, false);
  }
  ei_device_frame(g_keyboard, ei_now(g_ei));
  g_pressedKeys.clear();
}

}  // namespace

int main() {
  int eisFd = connectPortalEis();
  if (eisFd < 0) return 1;

  g_ei = ei_new_sender(nullptr);
  if (!g_ei || ei_setup_backend_fd(g_ei, eisFd) < 0) {
    std::cerr << "Failed to initialize libei sender backend\n";
    return 1;
  }
  waitForEiDevices();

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
  if (g_pointerAbs) ei_device_unref(g_pointerAbs);
  if (g_pointerRel) ei_device_unref(g_pointerRel);
  if (g_keyboard) ei_device_unref(g_keyboard);
  if (g_seat) ei_seat_unref(g_seat);
  if (g_ei) ei_unref(g_ei);
  return 0;
}
