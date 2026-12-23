#!/usr/bin/env bash
# OneShort UAT regression (Playwright), run against https://oneshort-uat.vercel.app. Read-only: guest sign-in.
#
#   scripts/uat-regression.sh             run the regression against the owner-approved baselines
#   scripts/uat-regression.sh --baseline  take fresh screenshots into e2e-uat/pending and open the review page
#   scripts/uat-regression.sh --approve   the owner approves what they reviewed: pending -> baselines
#   scripts/uat-regression.sh --report    open the last run's report (diffs side by side)
#
# Only the owner approves baselines. Nothing here ever turns a screenshot into a baseline on its own.
# Every run records its result in .data/uat-regression-last.json; scripts/vercel-deploy.sh --prod checks it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; W="$ROOT/web-next"; U="$W/e2e-uat"
UAT_URL="${UAT_URL:-https://oneshort-uat.vercel.app}"
LAST="$ROOT/.data/uat-regression-last.json"

creds() {  # the guest sign-in, straight from the private file into the environment; never printed
  local f="$ROOT/.data/guest-login.txt"
  [ -f "$f" ] || { echo "Missing $f (guest sign-in)"; exit 1; }
  UAT_EMAIL="$(sed -nE 's/^Email:[[:space:]]*([^[:space:]]+).*/\1/p' "$f" | head -1)"
  UAT_PASSWORD="$(sed -nE 's/^Password:[[:space:]]*([^[:space:]]+).*/\1/p' "$f" | head -1)"
  export UAT_EMAIL UAT_PASSWORD UAT_URL
}
served_bundle() { curl -s --max-time 60 "$UAT_URL/?v=$RANDOM" | grep -oE 'index-[A-Za-z0-9_-]+\.js' | head -1; }

case "${1:-}" in
  --baseline)
    creds; rm -rf "$U/pending"; mkdir -p "$U/pending"
    (cd "$W" && UAT_CAPTURE=1 npx playwright test -c playwright.uat.config.ts) || true
    node "$U/review.mjs"
    echo; echo "Review page: $U/review.html"
    echo "When you're happy with every screen:  scripts/uat-regression.sh --approve"
    command -v open >/dev/null && open "$U/review.html" || true ;;
  --approve)
    n=$(ls "$U/pending"/*.png 2>/dev/null | wc -l | tr -d ' ')
    [ "$n" -gt 0 ] || { echo "Nothing to approve. Run --baseline first."; exit 1; }
    mkdir -p "$U/baselines"; cp "$U/pending"/*.png "$U/baselines/"
    { echo "Approved by the owner on $(date '+%Y-%m-%d %H:%M %Z') against $UAT_URL ($(served_bundle))";
      (cd "$U/baselines" && ls *.png); } > "$U/baselines/APPROVED.txt"
    rm -rf "$U/pending" "$U/review.html"
    echo "Approved $n screenshots as the new baselines." ;;
  --report)
    (cd "$W" && npx playwright show-report e2e-uat/report) ;;
  "")
    [ -f "$U/baselines/APPROVED.txt" ] || { echo "No approved baselines yet. Run: scripts/uat-regression.sh --baseline, review, then --approve"; exit 1; }
    creds; status=0
    # An edge cache can briefly hand out the previous page: wait for the build just deployed (EXPECT_BUNDLE).
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do bundle="$(served_bundle)"; [ -z "${EXPECT_BUNDLE:-}" ] || [ "$bundle" = "$EXPECT_BUNDLE" ] && break; perl -e "select(undef,undef,undef,5)"; done
    (cd "$W" && npx playwright test -c playwright.uat.config.ts) || status=$?
    result=$([ $status -eq 0 ] && echo passed || echo failed)
    after="$(served_bundle)"
    if [ "$after" != "$bundle" ] || { [ -n "${EXPECT_BUNDLE:-}" ] && [ "$bundle" != "$EXPECT_BUNDLE" ]; }; then
      echo "UAT served ${bundle:-nothing} before and ${after:-nothing} after (expected ${EXPECT_BUNDLE:-either}): not counted."
      result=inconclusive; bundle="$after"; [ $status -eq 0 ] && status=1
    fi
    if [ "$UAT_URL" = "https://oneshort-uat.vercel.app" ]; then  # only a UAT run counts for the production gate
      printf '{"bundle": "%s", "result": "%s", "at": "%s"}\n' "$bundle" "$result" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$LAST"
    fi
    echo; echo "UAT regression $result for $bundle"
    [ $status -eq 0 ] || echo "See what changed: scripts/uat-regression.sh --report   (if the change is intended: --baseline, review, --approve)"
    exit $status ;;
  *) echo "usage: scripts/uat-regression.sh [--baseline | --approve | --report]"; exit 1 ;;
esac
