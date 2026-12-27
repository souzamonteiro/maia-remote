// Only request Accessibility after the host has granted remote control.
// Drop input while waiting instead of replaying clicks on the settings dialog.
function waitForAccessibility(preferences, ready) {
  if (preferences.isTrustedAccessibilityClient(true)) {
    ready();
    return null;
  }
  const timer = setInterval(() => {
    if (!preferences.isTrustedAccessibilityClient(false)) return;
    clearInterval(timer);
    ready();
  }, 1500);
  return () => clearInterval(timer);
}

module.exports = { waitForAccessibility };
