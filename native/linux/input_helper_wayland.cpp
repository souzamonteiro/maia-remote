#include <fcntl.h>
#include <libei-1.0/libei.h>
#include <linux/input-event-codes.h>
#include <poll.h>
#include <systemd/sd-bus.h>
#include <unistd.h>

#include <algorithm>
#include <cctype>
#include <cerrno>
#include <cstdint>
#include <iostream>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace {

std::unordered_set<uint32_t> g_pressedKeys;
std::unordered_set<uint32_t> g_pressedButtons;
std::unordered_set<struct ei_device*> g_emulating;

sd_bus* g_bus = nullptr;
struct ei* g_ei = nullptr;
struct ei_seat* g_seat = nullptr;
struct ei_device* g_pointerAbs = nullptr;
struct ei_device* g_pointerRel = nullptr;
struct ei_device* g_buttonOnlyDev = nullptr;
struct ei_device* g_scrollOnlyDev = nullptr;
struct ei_device* g_keyboard = nullptr;
uint32_t g_sequence = 0;
bool g_disconnected = false;

bool g_hasLastPos = false;
double g_lastNx = 0.5;
double g_lastNy = 0.5;
int g_moveLogCount = 0;
int g_keyLogCount = 0;

double clamp01(double v) {
  return std::max(0.0, std::min(1.0, v));
}

bool isEmulating(struct ei_device* dev) {
  return dev != nullptr && g_emulating.count(dev) > 0;
}

bool computeAbsBounds(struct ei_device* dev, double& minX, double& minY, double& width, double& height) {
  if (!dev) return false;
  size_t idx = 0;
  bool found = false;
  double maxX = 0.0;
  double maxY = 0.0;
  while (struct ei_region* region = ei_device_get_region(dev, idx++)) {
    double rx = static_cast<double>(ei_region_get_x(region));
    double ry = static_cast<double>(ei_region_get_y(region));
    double rw = static_cast<double>(ei_region_get_width(region));
    double rh = static_cast<double>(ei_region_get_height(region));
    if (rw <= 0 || rh <= 0) continue;
    if (!found) {
      minX = rx;
      minY = ry;
      maxX = rx + rw;
      maxY = ry + rh;
      found = true;
    } else {
      minX = std::min(minX, rx);
      minY = std::min(minY, ry);
      maxX = std::max(maxX, rx + rw);
      maxY = std::max(maxY, ry + rh);
    }
  }
  if (!found) return false;
  width = maxX - minX;
  height = maxY - minY;
  return width > 0 && height > 0;
}

bool useAbsPointer() {
  double minX = 0, minY = 0, w = 0, h = 0;
  return isEmulating(g_pointerAbs) && computeAbsBounds(g_pointerAbs, minX, minY, w, h);
}

struct PortalContext {
  sd_bus* bus = nullptr;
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
        if (sd_bus_message_read(m, "s", &key) > 0 && key && std::string(key) == "session_handle") {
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

std::string buildPredictedRequestPath(sd_bus* bus, const std::string& token) {
  const char* unique = nullptr;
  if (sd_bus_get_unique_name(bus, &unique) < 0 || !unique) return "";
  std::string sender(unique);
  if (!sender.empty() && sender[0] == ':') sender.erase(0, 1);
  for (char& c : sender) {
    if (c == '.') c = '_';
  }
  return "/org/freedesktop/portal/desktop/request/" + sender + "/" + token;
}

bool waitPortalSignal(PortalContext& ctx, sd_bus_slot* slot) {
  while (!ctx.gotResponse) {
    int r = sd_bus_process(ctx.bus, nullptr);
    if (r < 0) break;
    if (r == 0) sd_bus_wait(ctx.bus, 100000);
  }
  sd_bus_slot_unref(slot);
  return ctx.gotResponse && ctx.responseCode == 0;
}

void pumpBusEvents() {
  if (!g_bus) return;
  while (sd_bus_process(g_bus, nullptr) > 0) {
    // Keep the D-Bus connection alive so xdg-desktop-portal preserves the session.
  }
}

int connectPortalEis() {
  PortalContext ctx;
  if (sd_bus_open_user(&ctx.bus) < 0) {
    std::cerr << "[wayland] Failed to open user D-Bus for RemoteDesktop portal\n";
    return -1;
  }

  std::string pidSuffix = std::to_string(static_cast<long>(getpid()));
  sd_bus_error err = SD_BUS_ERROR_NULL;
  sd_bus_message* reply = nullptr;
  const char* reqPath = nullptr;

  // 1. CreateSession
  std::string createToken = "maia_create_" + pidSuffix;
  std::string sessToken = "maia_sess_" + pidSuffix;
  std::string predictedCreate = buildPredictedRequestPath(ctx.bus, createToken);
  sd_bus_slot* slot = nullptr;
  ctx.gotResponse = false;
  ctx.responseCode = 999;
  if (!predictedCreate.empty()) {
    sd_bus_match_signal(
        ctx.bus, &slot, "org.freedesktop.portal.Desktop", predictedCreate.c_str(),
        "org.freedesktop.portal.Request", "Response", onPortalResponse, &ctx);
  }

  int r = sd_bus_call_method(
      ctx.bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
      "org.freedesktop.portal.RemoteDesktop", "CreateSession", &err, &reply,
      "a{sv}", 2,
      "handle_token", "s", createToken.c_str(),
      "session_handle_token", "s", sessToken.c_str());
  if (r < 0 || sd_bus_message_read(reply, "o", &reqPath) < 0) {
    std::cerr << "[wayland] RemoteDesktop.CreateSession failed: " << (err.message ? err.message : "") << "\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_slot_unref(slot);
    sd_bus_unref(ctx.bus);
    return -1;
  }
  if (!slot || (reqPath && predictedCreate != reqPath)) {
    sd_bus_slot_unref(slot);
    slot = nullptr;
    sd_bus_match_signal(
        ctx.bus, &slot, "org.freedesktop.portal.Desktop", reqPath,
        "org.freedesktop.portal.Request", "Response", onPortalResponse, &ctx);
  }
  sd_bus_message_unref(reply);
  if (!waitPortalSignal(ctx, slot) || ctx.sessionHandle.empty()) {
    std::cerr << "[wayland] RemoteDesktop.CreateSession denied or cancelled\n";
    sd_bus_unref(ctx.bus);
    return -1;
  }

  // 2. SelectDevices (1 = keyboard, 2 = pointer -> 3)
  std::string devToken = "maia_devices_" + pidSuffix;
  std::string predictedDev = buildPredictedRequestPath(ctx.bus, devToken);
  slot = nullptr;
  ctx.gotResponse = false;
  ctx.responseCode = 999;
  if (!predictedDev.empty()) {
    sd_bus_match_signal(
        ctx.bus, &slot, "org.freedesktop.portal.Desktop", predictedDev.c_str(),
        "org.freedesktop.portal.Request", "Response", onPortalResponse, &ctx);
  }

  reply = nullptr;
  r = sd_bus_call_method(
      ctx.bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
      "org.freedesktop.portal.RemoteDesktop", "SelectDevices", &err, &reply,
      "oa{sv}", ctx.sessionHandle.c_str(), 2,
      "handle_token", "s", devToken.c_str(),
      "types", "u", static_cast<uint32_t>(3));
  if (r < 0 || sd_bus_message_read(reply, "o", &reqPath) < 0) {
    std::cerr << "[wayland] RemoteDesktop.SelectDevices failed: " << (err.message ? err.message : "") << "\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_slot_unref(slot);
    sd_bus_unref(ctx.bus);
    return -1;
  }
  if (!slot || (reqPath && predictedDev != reqPath)) {
    sd_bus_slot_unref(slot);
    slot = nullptr;
    sd_bus_match_signal(
        ctx.bus, &slot, "org.freedesktop.portal.Desktop", reqPath,
        "org.freedesktop.portal.Request", "Response", onPortalResponse, &ctx);
  }
  sd_bus_message_unref(reply);
  if (!waitPortalSignal(ctx, slot)) {
    std::cerr << "[wayland] RemoteDesktop.SelectDevices rejected\n";
    sd_bus_unref(ctx.bus);
    return -1;
  }

  // 3. Start (triggers the OS permission dialog)
  std::string startToken = "maia_start_" + pidSuffix;
  std::string predictedStart = buildPredictedRequestPath(ctx.bus, startToken);
  slot = nullptr;
  ctx.gotResponse = false;
  ctx.responseCode = 999;
  if (!predictedStart.empty()) {
    sd_bus_match_signal(
        ctx.bus, &slot, "org.freedesktop.portal.Desktop", predictedStart.c_str(),
        "org.freedesktop.portal.Request", "Response", onPortalResponse, &ctx);
  }

  reply = nullptr;
  r = sd_bus_call_method(
      ctx.bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
      "org.freedesktop.portal.RemoteDesktop", "Start", &err, &reply,
      "osa{sv}", ctx.sessionHandle.c_str(), "", 1,
      "handle_token", "s", startToken.c_str());
  if (r < 0 || sd_bus_message_read(reply, "o", &reqPath) < 0) {
    std::cerr << "[wayland] RemoteDesktop.Start failed: " << (err.message ? err.message : "") << "\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_slot_unref(slot);
    sd_bus_unref(ctx.bus);
    return -1;
  }
  if (!slot || (reqPath && predictedStart != reqPath)) {
    sd_bus_slot_unref(slot);
    slot = nullptr;
    sd_bus_match_signal(
        ctx.bus, &slot, "org.freedesktop.portal.Desktop", reqPath,
        "org.freedesktop.portal.Request", "Response", onPortalResponse, &ctx);
  }
  sd_bus_message_unref(reply);
  if (!waitPortalSignal(ctx, slot)) {
    std::cerr << "[wayland] RemoteDesktop.Start denied by user\n";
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
    std::cerr << "[wayland] RemoteDesktop.ConnectToEIS failed: " << (err.message ? err.message : "") << "\n";
    sd_bus_error_free(&err);
    sd_bus_message_unref(reply);
    sd_bus_unref(ctx.bus);
    return -1;
  }

  int dupFd = dup(eisFd);
  sd_bus_message_unref(reply);

  // Keep ctx.bus open for the entire lifetime of the helper!
  g_bus = ctx.bus;
  std::cerr << "[wayland] Portal RemoteDesktop session active and connected to EIS\n";
  return dupFd;
}

void clearDeviceRef(struct ei_device*& slot, struct ei_device* target) {
  if (slot == target) {
    ei_device_unref(slot);
    slot = nullptr;
  }
}

std::string describeRegions(struct ei_device* dev) {
  std::ostringstream oss;
  size_t idx = 0;
  int count = 0;
  while (struct ei_region* r = ei_device_get_region(dev, idx++)) {
    if (count > 0) oss << ", ";
    oss << "(" << ei_region_get_x(r) << "," << ei_region_get_y(r)
        << " " << ei_region_get_width(r) << "x" << ei_region_get_height(r)
        << " s=" << ei_region_get_physical_scale(r) << ")";
    count++;
  }
  return std::to_string(count) + (count ? " [" + oss.str() + "]" : "");
}

void pumpEiEvents() {
  pumpBusEvents();
  if (!g_ei) return;
  ei_dispatch(g_ei);
  while (struct ei_event* ev = ei_get_event(g_ei)) {
    switch (ei_event_get_type(ev)) {
      case EI_EVENT_CONNECT: {
        std::cerr << "[wayland] libei connected to compositor EIS\n";
        break;
      }
      case EI_EVENT_DISCONNECT: {
        std::cerr << "[wayland] libei disconnected from compositor EIS\n";
        g_disconnected = true;
        g_emulating.clear();
        break;
      }
      case EI_EVENT_SEAT_ADDED: {
        if (g_seat) ei_seat_unref(g_seat);
        g_seat = ei_seat_ref(ei_event_get_seat(ev));
        ei_seat_bind_capabilities(
            g_seat,
            EI_DEVICE_CAP_POINTER,
            EI_DEVICE_CAP_POINTER_ABSOLUTE,
            EI_DEVICE_CAP_KEYBOARD,
            EI_DEVICE_CAP_BUTTON,
            EI_DEVICE_CAP_SCROLL,
            nullptr);
        break;
      }
      case EI_EVENT_DEVICE_ADDED: {
        struct ei_device* dev = ei_event_get_device(ev);
        bool hasAbs = ei_device_has_capability(dev, EI_DEVICE_CAP_POINTER_ABSOLUTE);
        bool hasRel = ei_device_has_capability(dev, EI_DEVICE_CAP_POINTER);
        bool hasBtn = ei_device_has_capability(dev, EI_DEVICE_CAP_BUTTON);
        bool hasScr = ei_device_has_capability(dev, EI_DEVICE_CAP_SCROLL);
        bool hasKbd = ei_device_has_capability(dev, EI_DEVICE_CAP_KEYBOARD);

        if (hasAbs) {
          if (g_pointerAbs) ei_device_unref(g_pointerAbs);
          g_pointerAbs = ei_device_ref(dev);
        }
        if (hasRel) {
          if (g_pointerRel) ei_device_unref(g_pointerRel);
          g_pointerRel = ei_device_ref(dev);
        }
        if (hasBtn && !hasAbs && !hasRel) {
          if (g_buttonOnlyDev) ei_device_unref(g_buttonOnlyDev);
          g_buttonOnlyDev = ei_device_ref(dev);
        }
        if (hasScr && !hasAbs && !hasRel) {
          if (g_scrollOnlyDev) ei_device_unref(g_scrollOnlyDev);
          g_scrollOnlyDev = ei_device_ref(dev);
        }
        if (hasKbd) {
          if (g_keyboard) ei_device_unref(g_keyboard);
          g_keyboard = ei_device_ref(dev);
        }
        break;
      }
      case EI_EVENT_DEVICE_RESUMED: {
        struct ei_device* dev = ei_event_get_device(ev);
        if (g_emulating.insert(dev).second) {
          ei_device_start_emulating(dev, ++g_sequence);
          const char* name = ei_device_get_name(dev);
          std::cerr << "[wayland] Device resumed: " << (name ? name : "unnamed")
                    << " abs=" << ei_device_has_capability(dev, EI_DEVICE_CAP_POINTER_ABSOLUTE)
                    << " rel=" << ei_device_has_capability(dev, EI_DEVICE_CAP_POINTER)
                    << " btn=" << ei_device_has_capability(dev, EI_DEVICE_CAP_BUTTON)
                    << " scr=" << ei_device_has_capability(dev, EI_DEVICE_CAP_SCROLL)
                    << " kbd=" << ei_device_has_capability(dev, EI_DEVICE_CAP_KEYBOARD)
                    << " regions=" << describeRegions(dev)
                    << "\n";
        }
        break;
      }
      case EI_EVENT_DEVICE_PAUSED: {
        struct ei_device* dev = ei_event_get_device(ev);
        const char* name = ei_device_get_name(dev);
        std::cerr << "[wayland] Device paused: " << (name ? name : "unnamed") << "\n";
        g_emulating.erase(dev);
        break;
      }
      case EI_EVENT_DEVICE_REMOVED: {
        struct ei_device* dev = ei_event_get_device(ev);
        const char* name = ei_device_get_name(dev);
        std::cerr << "[wayland] Device removed: " << (name ? name : "unnamed") << "\n";
        g_emulating.erase(dev);
        clearDeviceRef(g_pointerAbs, dev);
        clearDeviceRef(g_pointerRel, dev);
        clearDeviceRef(g_buttonOnlyDev, dev);
        clearDeviceRef(g_scrollOnlyDev, dev);
        clearDeviceRef(g_keyboard, dev);
        break;
      }
      default:
        break;
    }
    ei_event_unref(ev);
  }
}

void waitForEiDevices(int timeoutMs = 3000) {
  if (!g_ei) return;
  int fd = ei_get_fd(g_ei);
  if (fd < 0) return;
  struct pollfd pfd{fd, POLLIN, 0};
  int elapsed = 0;
  int readySince = -1;
  while (elapsed < timeoutMs && !g_disconnected) {
    pumpEiEvents();
    bool hasPointer = isEmulating(g_pointerAbs) || isEmulating(g_pointerRel);
    bool hasKeyboard = isEmulating(g_keyboard);
    if (hasPointer && hasKeyboard) {
      if (useAbsPointer()) break;
      if (readySince < 0) readySince = elapsed;
      if (elapsed - readySince >= 200) break;
    }
    int r = poll(&pfd, 1, 50);
    if (r > 0) {
      pumpEiEvents();
    }
    elapsed += 50;
  }
  std::cerr << "[wayland] Ready: useAbs=" << useAbsPointer()
            << " hasRel=" << isEmulating(g_pointerRel)
            << " hasKbd=" << isEmulating(g_keyboard) << "\n";
}

struct ei_device* resolveActivePointer() {
  if (useAbsPointer()) return g_pointerAbs;
  if (isEmulating(g_pointerRel)) return g_pointerRel;
  return nullptr;
}

struct ei_device* resolveButtonDevice() {
  struct ei_device* ptr = resolveActivePointer();
  if (ptr && ei_device_has_capability(ptr, EI_DEVICE_CAP_BUTTON)) return ptr;
  if (isEmulating(g_buttonOnlyDev)) return g_buttonOnlyDev;
  if (isEmulating(g_pointerAbs) && ei_device_has_capability(g_pointerAbs, EI_DEVICE_CAP_BUTTON)) return g_pointerAbs;
  if (isEmulating(g_pointerRel) && ei_device_has_capability(g_pointerRel, EI_DEVICE_CAP_BUTTON)) return g_pointerRel;
  return nullptr;
}

struct ei_device* resolveScrollDevice() {
  struct ei_device* ptr = resolveActivePointer();
  if (ptr && ei_device_has_capability(ptr, EI_DEVICE_CAP_SCROLL)) return ptr;
  if (isEmulating(g_scrollOnlyDev)) return g_scrollOnlyDev;
  if (isEmulating(g_pointerAbs) && ei_device_has_capability(g_pointerAbs, EI_DEVICE_CAP_SCROLL)) return g_pointerAbs;
  if (isEmulating(g_pointerRel) && ei_device_has_capability(g_pointerRel, EI_DEVICE_CAP_SCROLL)) return g_pointerRel;
  return nullptr;
}

void sendMouseMove(double nx, double ny) {
  pumpEiEvents();
  double cnx = clamp01(nx);
  double cny = clamp01(ny);

  double minX = 0.0, minY = 0.0, w = 0.0, h = 0.0;
  if (isEmulating(g_pointerAbs) && computeAbsBounds(g_pointerAbs, minX, minY, w, h)) {
    double x = minX + cnx * w;
    double y = minY + cny * h;
    // Keep coordinates strictly inside a valid compositor region
    if (!ei_device_get_region_at(g_pointerAbs, x, y)) {
      if (struct ei_region* r0 = ei_device_get_region(g_pointerAbs, 0)) {
        double rx = static_cast<double>(ei_region_get_x(r0));
        double ry = static_cast<double>(ei_region_get_y(r0));
        double rw = static_cast<double>(ei_region_get_width(r0));
        double rh = static_cast<double>(ei_region_get_height(r0));
        x = std::max(rx, std::min(rx + rw - 1.0, x));
        y = std::max(ry, std::min(ry + rh - 1.0, y));
      }
    }
    if (g_moveLogCount < 5) {
      std::cerr << "[wayland] move abs (" << cnx << "," << cny << ") -> (" << x << "," << y << ")\n";
      g_moveLogCount++;
    }
    ei_device_pointer_motion_absolute(g_pointerAbs, x, y);
    ei_device_frame(g_pointerAbs, ei_now(g_ei));
  } else if (isEmulating(g_pointerRel)) {
    if (g_hasLastPos) {
      double dx = (cnx - g_lastNx) * 1920.0;
      double dy = (cny - g_lastNy) * 1080.0;
      if (dx != 0.0 || dy != 0.0) {
        if (g_moveLogCount < 5) {
          std::cerr << "[wayland] move rel delta=(" << dx << "," << dy << ")\n";
          g_moveLogCount++;
        }
        ei_device_pointer_motion(g_pointerRel, dx, dy);
        ei_device_frame(g_pointerRel, ei_now(g_ei));
      }
    }
  }
  g_lastNx = cnx;
  g_lastNy = cny;
  g_hasLastPos = true;
}

void sendMouseButton(int button, bool down, double nx, double ny) {
  sendMouseMove(nx, ny);
  struct ei_device* dev = resolveButtonDevice();
  if (!dev) return;
  uint32_t code = BTN_LEFT;
  if (button == 1) code = BTN_MIDDLE;
  else if (button == 2) code = BTN_RIGHT;
  std::cerr << "[wayland] button " << code << " down=" << down
            << " dev=" << (ei_device_get_name(dev) ? ei_device_get_name(dev) : "unnamed") << "\n";
  ei_device_button_button(dev, code, down);
  ei_device_frame(dev, ei_now(g_ei));
  if (down) g_pressedButtons.insert(code);
  else g_pressedButtons.erase(code);
}

void sendWheel(int dx, int dy) {
  pumpEiEvents();
  struct ei_device* dev = resolveScrollDevice();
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
  if (!isEmulating(g_keyboard)) return;
  uint32_t kc = mapDomCodeToEvdev(code);
  if (!kc) return;
  if (g_keyLogCount < 5) {
    std::cerr << "[wayland] key " << code << " (kc=" << kc << ") down=" << down << "\n";
    g_keyLogCount++;
  }
  ei_device_keyboard_key(g_keyboard, kc, down);
  ei_device_frame(g_keyboard, ei_now(g_ei));
  if (down) g_pressedKeys.insert(kc);
  else g_pressedKeys.erase(kc);
}

void releaseAll() {
  if (isEmulating(g_keyboard) && !g_pressedKeys.empty()) {
    for (uint32_t kc : g_pressedKeys) {
      ei_device_keyboard_key(g_keyboard, kc, false);
    }
    ei_device_frame(g_keyboard, ei_now(g_ei));
  }
  g_pressedKeys.clear();

  struct ei_device* btnDev = resolveButtonDevice();
  if (btnDev && !g_pressedButtons.empty()) {
    for (uint32_t btn : g_pressedButtons) {
      ei_device_button_button(btnDev, btn, false);
    }
    ei_device_frame(btnDev, ei_now(g_ei));
  }
  g_pressedButtons.clear();
}

void handleCommandLine(const std::string& line) {
  std::istringstream iss(line);
  char op = 0;
  if (!(iss >> op)) return;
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
    releaseAll();
  }
}

}  // namespace

int main() {
  int eisFd = connectPortalEis();
  if (eisFd < 0) return 1;

  g_ei = ei_new_sender(nullptr);
  if (!g_ei) {
    std::cerr << "[wayland] Failed to allocate libei sender\n";
    close(eisFd);
    if (g_bus) sd_bus_unref(g_bus);
    return 1;
  }
  ei_configure_name(g_ei, "Maia Remote");
  if (ei_setup_backend_fd(g_ei, eisFd) < 0) {
    std::cerr << "[wayland] Failed to initialize libei sender backend\n";
    ei_unref(g_ei);
    close(eisFd);
    if (g_bus) sd_bus_unref(g_bus);
    return 1;
  }
  waitForEiDevices();

  int stdinFlags = fcntl(STDIN_FILENO, F_GETFL, 0);
  if (stdinFlags >= 0) {
    fcntl(STDIN_FILENO, F_SETFL, stdinFlags | O_NONBLOCK);
  }

  std::string buffer;
  char chunk[4096];
  bool stdinOpen = true;

  while (!g_disconnected && stdinOpen) {
    std::vector<struct pollfd> pfds;
    pfds.push_back({STDIN_FILENO, POLLIN, 0});
    int eiFd = ei_get_fd(g_ei);
    if (eiFd >= 0) pfds.push_back({eiFd, POLLIN, 0});
    int busFd = g_bus ? sd_bus_get_fd(g_bus) : -1;
    if (busFd >= 0) pfds.push_back({busFd, POLLIN, 0});

    int r = poll(pfds.data(), pfds.size(), 100);
    if (r < 0) {
      if (errno == EINTR) continue;
      break;
    }

    pumpEiEvents();

    if (pfds[0].revents & (POLLIN | POLLHUP | POLLERR)) {
      while (true) {
        ssize_t n = read(STDIN_FILENO, chunk, sizeof(chunk));
        if (n > 0) {
          buffer.append(chunk, static_cast<size_t>(n));
          size_t pos = 0;
          while ((pos = buffer.find('\n')) != std::string::npos) {
            std::string line = buffer.substr(0, pos);
            buffer.erase(0, pos + 1);
            handleCommandLine(line);
          }
        } else if (n == 0) {
          stdinOpen = false;
          break;
        } else {
          if (errno == EAGAIN || errno == EWOULDBLOCK) break;
          if (errno == EINTR) continue;
          stdinOpen = false;
          break;
        }
      }
    }
  }

  releaseAll();
  for (struct ei_device* dev : g_emulating) {
    ei_device_stop_emulating(dev);
  }
  g_emulating.clear();
  if (g_pointerAbs) ei_device_unref(g_pointerAbs);
  if (g_pointerRel) ei_device_unref(g_pointerRel);
  if (g_buttonOnlyDev) ei_device_unref(g_buttonOnlyDev);
  if (g_scrollOnlyDev) ei_device_unref(g_scrollOnlyDev);
  if (g_keyboard) ei_device_unref(g_keyboard);
  if (g_seat) ei_seat_unref(g_seat);
  if (g_ei) ei_unref(g_ei);
  if (g_bus) sd_bus_unref(g_bus);
  return 0;
}
