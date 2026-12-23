#!/usr/bin/env bash
# Publish OneShort to Vercel (website + API in one project; database on MongoDB Atlas).
#   scripts/vercel-deploy.sh --uat    the test site, https://oneshort-uat.vercel.app (UAT database, no timed jobs)
#   scripts/vercel-deploy.sh --prod   the real site, https://oneshort.co (only after the owner says "go live")
# Changes go to UAT first, get tested there, and are then published to production from the same code.
#
# Pipeline: --uat deploys, waits until UAT serves the new build, then runs the Playwright regression against it
# (scripts/uat-regression.sh). --prod refuses unless that exact build passed the UAT regression.
# Emergency only: --prod --skip-uat-check (prints a warning; say why in the release note).
# Builds the web app into backend/public (served by Vercel's CDN) and puts its index.html inside the API
# package, because the API answers page requests so shared links carry the right preview (app/web_pages.py).
# Settings live in the Vercel project (scripts/vercel-env.py); nothing secret is uploaded from this folder.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; B="$ROOT/backend"
rm -rf "$B/public" "$B/app/web_static"
(cd "$ROOT/web-next" && npx vite build --outDir "$B/public" --emptyOutDir >/dev/null)
[ -f "$B/public/index.html" ] || { echo "build produced no index.html"; exit 1; }
mkdir -p "$B/app/web_static" && mv "$B/public/index.html" "$B/app/web_static/index.html"
BUNDLE="$(grep -oE 'index-[A-Za-z0-9_-]+\.js' "$B/app/web_static/index.html" | head -1)"
LAST="$ROOT/.data/uat-regression-last.json"
cd "$B"
case "${1:-}" in
  --prod)
    if [ "${2:-}" = "--skip-uat-check" ]; then
      echo "WARNING: publishing $BUNDLE to production WITHOUT a passing UAT regression."
    else
      grep -q "\"bundle\": \"$BUNDLE\", \"result\": \"passed\"" "$LAST" 2>/dev/null || {
        echo "Stopped: build $BUNDLE has not passed the UAT regression."
        echo "Last UAT run: $(cat "$LAST" 2>/dev/null || echo none)"
        echo "Deploy it to UAT first (scripts/vercel-deploy.sh --uat), let the regression pass, then --prod."
        exit 1; }
      echo "UAT regression passed for $BUNDLE. Publishing to production."
    fi
    npx --yes vercel deploy --prod --yes ;;
  --uat)  # same code, the other Vercel project: its settings point at the UAT database
    ORG="$(sed -E 's/.*"orgId":"([^"]+)".*/\1/' .vercel/project.json)"
    [ -f "$ROOT/.data/vercel-uat-project-id" ] || { echo "UAT project id missing: see scripts/vercel-env.py --uat"; exit 1; }
    VERCEL_ORG_ID="$ORG" VERCEL_PROJECT_ID="$(cat "$ROOT/.data/vercel-uat-project-id")" npx --yes vercel deploy --prod --yes
    # Wait (up to ~2 min) until UAT serves this build, then run the regression against it.
    for _ in $(seq 1 24); do
      curl -s --max-time 20 "https://oneshort-uat.vercel.app/?v=$RANDOM" | grep -q "$BUNDLE" && break
      perl -e 'select(undef,undef,undef,5)'
    done
    echo; echo "UAT now serves $BUNDLE. Running the UAT regression…"
    if [ "${2:-}" = "--no-regression" ]; then echo "Regression skipped (--no-regression)."; exit 0; fi
    EXPECT_BUNDLE="$BUNDLE" "$ROOT/scripts/uat-regression.sh" ;;
  *) echo "usage: scripts/vercel-deploy.sh --uat [--no-regression] | --prod [--skip-uat-check]"; exit 1 ;;
esac
