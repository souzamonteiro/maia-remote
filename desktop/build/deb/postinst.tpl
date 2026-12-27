#!/bin/bash
set -e
app='/opt/${sanitizedProductName}/${executable}'
update-alternatives --install '/usr/bin/${executable}' '${executable}' "$app" 100

# Root can create namespaces even when AppArmor restricts ordinary users.
# Only the installed executable may use the Chromium namespace sandbox.
profile=/etc/apparmor.d/maia-remote-desktop
if [[ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns && -f /etc/apparmor.d/abi/4.0 ]] && command -v apparmor_parser >/dev/null; then
    if [[ ! -e "$profile" ]]; then
        cat > "$profile" <<'PROFILE'
# Managed by maia-remote-desktop
abi <abi/4.0>,
include <tunables/global>

profile maia-remote-desktop "/opt/${sanitizedProductName}/${executable}" flags=(unconfined) {
  userns,
  include if exists <local/maia-remote-desktop>
}
PROFILE
        chmod 0644 "$profile"
    fi
    apparmor_parser -r "$profile"
elif ! unshare --user true 2>/dev/null; then
    # Standard Electron fallback for systems without user namespaces.
    chmod 4755 '/opt/${sanitizedProductName}/chrome-sandbox'
fi

if command -v update-desktop-database >/dev/null; then
    update-desktop-database /usr/share/applications || true
fi
