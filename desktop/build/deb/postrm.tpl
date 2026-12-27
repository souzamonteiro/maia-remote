#!/bin/bash
set -e
case "$1" in
    remove|purge)
        update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
        profile=/etc/apparmor.d/maia-remote-desktop
        if [[ -f "$profile" ]] && grep -Fxq '# Managed by maia-remote-desktop' "$profile"; then
            if command -v apparmor_parser >/dev/null; then
                apparmor_parser -R "$profile" || true
            fi
            rm -f "$profile"
        fi
        ;;
esac
