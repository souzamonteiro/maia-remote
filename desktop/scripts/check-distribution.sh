#!/usr/bin/env bash
# Run after staging the installer set, or in a checkout with Git LFS pulled.
set -euo pipefail
cd "$(dirname "$0")/../dist"
version=$(node -p "require('../package.json').version")
packages=(
  "maia-remote-desktop_${version}_amd64.deb"
  "Maia Remote-$version.AppImage"
  "windows/Maia Remote Setup $version.exe"
  "windows/Maia Remote $version.exe"
  "macos/Maia Remote-$version.dmg"
  "macos/Maia Remote-$version-arm64.dmg"
  "macos/Maia Remote-$version-mac.zip"
  "macos/Maia Remote-$version-arm64-mac.zip"
)
diff -u <(printf '%s\n' SHA256SUMS.txt "${packages[@]}" | LC_ALL=C sort) \
        <(git ls-files . | LC_ALL=C sort)
git diff --exit-code -- . ../../README.md ../package.json
diff -u <(printf '%s\n' "${packages[@]}" | LC_ALL=C sort) \
        <(cut -c67- SHA256SUMS.txt | LC_ALL=C sort)
sha256sum --check --strict SHA256SUMS.txt
for file in "${packages[@]}"; do
  base=https://media.githubusercontent.com/media
  if [[ $file == *.deb ]]; then
    base=https://raw.githubusercontent.com
    [[ $(git cat-file -s ":./$file") == $(stat -c%s "$file") ]]
  else
    digest=$(sha256sum "$file" | cut -d' ' -f1)
    git show ":./$file" | grep -Fx "oid sha256:$digest" >/dev/null
  fi
  url="$base/souzamonteiro/maia-remote/main/desktop/dist/${file// /%20}"
  grep -Fq "($url)" ../../README.md || { echo "Missing link: $url" >&2; exit 1; }
done
echo "Verified all eight installers for $version"
