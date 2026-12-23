#!/usr/bin/env bash
# Material Symbols is 5 MB as a full variable font. This keeps only the icons the app uses: every snake_case
# string literal in src/ is a candidate glyph name (Material Symbols names its glyphs after the icon ligature),
# producing src/assets/material-symbols.woff2.
#   web-next/scripts/subset-icons.sh      (run after adding icons; the build does not run it)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/node_modules/material-symbols/material-symbols-rounded.woff2"
OUT="$ROOT/src/assets/material-symbols.woff2"
mkdir -p "$ROOT/src/assets"
NAMES=$(grep -rhoE '"[a-z][a-z0-9_]{2,}"' "$ROOT/src" --include='*.tsx' --include='*.ts' | tr -d '"' | sort -u | paste -sd, -)
uvx --from 'fonttools[woff]' pyftsubset "$SRC" --glyphs="$NAMES" --text="abcdefghijklmnopqrstuvwxyz0123456789_" \
  --layout-features='liga,calt,rlig' --no-layout-closure --ignore-missing-glyphs --flavor=woff2 --no-hinting --output-file="$OUT"
ls -la "$OUT"
