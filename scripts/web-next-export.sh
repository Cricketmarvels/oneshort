#!/usr/bin/env bash
# Build the new web app (web-next: Vite + React + Tailwind) and swap it into .data/web-app atomically, so the
# running web server never serves a half-built folder. The previous Expo web export is replaced by this build.
#   scripts/web-next-export.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; D="$ROOT/.data"; OUT="$D/web-app"; TMP="$D/web-app.next"; OLD="$D/web-app.prev"
rm -rf "$TMP" "$OLD"
(cd "$ROOT/web-next" && npx vite build --outDir "$TMP" --emptyOutDir >/dev/null)
[ -f "$TMP/index.html" ] || { echo "build produced no index.html"; exit 1; }
[ -d "$OUT" ] && mv "$OUT" "$OLD"
mv "$TMP" "$OUT"
rm -rf "$OLD"
echo "web app updated: $OUT"
