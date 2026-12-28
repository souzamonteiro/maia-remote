#!/usr/bin/env bash
# Regenerate the tracked platform icons on Linux x64 with Inkscape, ImageMagick and app-builder.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/icons
builder=node_modules/app-builder-bin/linux/x64/app-builder
for size in 16 24 32 48 64 128 256 512; do
  inkscape ../client/images/maia-remote.svg --export-width="$size" --export-filename="build/icons/${size}x${size}.png"
done
cp build/icons/32x32.png ../client/images/tray.png
cp build/icons/256x256.png ../client/images/window.png
inkscape ../client/images/maia-remote.svg --export-width=1024 --export-filename=build/maia-1024.png
"$builder" icon --format=icns --input="$PWD/build/maia-1024.png" --out="$PWD/build"
convert build/icons/{16x16,24x24,32x32,48x48,64x64,128x128,256x256}.png build/icon.ico
# Finder uses points. Match the 600 x 360 pt window at 72 dpi.
inkscape build/dmg-background.svg --export-dpi=72 --export-filename=build/dmg-background.png
