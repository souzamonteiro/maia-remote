// Inspect the actual CoreGraphics events without posting to the runner's desktop.
#include <ApplicationServices/ApplicationServices.h>
#include <CoreGraphics/CoreGraphics.h>
#include <cassert>

static CGEventType lastEvent;
static void recordEvent(CGEventTapLocation, CGEventRef event) {
  lastEvent = CGEventGetType(event);
}

#define CGEventPost recordEvent
#define main helperMain
#include "input_helper.cpp"
#undef main
#undef CGEventPost

int main() {
  const CGEventType drags[] = {kCGEventLeftMouseDragged, kCGEventOtherMouseDragged,
                               kCGEventRightMouseDragged};
  const CGEventType ups[] = {kCGEventLeftMouseUp, kCGEventOtherMouseUp, kCGEventRightMouseUp};
  for (int i = 0; i < 3; ++i) {
    sendMouseButton(i, true, 0.1, 0.1);
    sendMouseMove(0.2, 0.2);
    assert(lastEvent == drags[i]);
    releaseAll();
    assert(lastEvent == ups[i]);
    sendMouseMove(0.3, 0.3);
    assert(lastEvent == kCGEventMouseMoved);
  }
}
