#!/usr/bin/env bash
# Generates compact brand variants (RI mark crops + favicon/app-icon sizes)
# from the official Rising Innovators Hub logo using macOS `sips`.
#
# Usage:
#   1. Place the official logo at frontend/public/images/rising-innovators-logo.png
#   2. Run: scripts/generate-brand-assets.sh
#
# Outputs (in frontend/public/images/):
#   brand-mark.png       square centre crop of the logo (emblem area)
#   icon-512.png         PWA / large app icon
#   icon-192.png         PWA icon
#   apple-touch-icon.png 180x180 home-screen icon
#   icon-32.png          browser favicon
#   icon-16.png          browser favicon (small)
#
# Note: the square crop is centre-based. If the emblem sits left/right of the
# wordmark in the artwork, adjust the crop before resizing (see sips -c).
# After generating, point layout.tsx icons at icon-32.png / apple-touch-icon.png
# if you prefer the derived mark over the full logo for tiny sizes.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/frontend/public/images/rising-innovators-logo.png"
OUT="$ROOT/frontend/public/images"

if [ ! -f "$SRC" ]; then
  echo "Official logo not found: $SRC" >&2
  echo "Place the logo image there first, then re-run this script." >&2
  exit 1
fi

W="$(sips -g pixelWidth "$SRC" | awk '/pixelWidth/ {print $2}')"
H="$(sips -g pixelHeight "$SRC" | awk '/pixelHeight/ {print $2}')"
S=$(( W < H ? W : H ))

MARK="$OUT/brand-mark.png"
echo "Cropping ${S}x${S} brand mark from ${W}x${H} logo..."
sips -c "$S" "$S" "$SRC" --out "$MARK" >/dev/null

for size in 512 192 180 32 16; do
  echo "Writing icon-${size}.png..."
  sips -z "$size" "$size" "$MARK" --out "$OUT/icon-${size}.png" >/dev/null
done

cp "$OUT/icon-180.png" "$OUT/apple-touch-icon.png"
echo "Done. Derived brand assets are in $OUT"
