#!/usr/bin/env bash
# Step 143: runs Clipora's end-to-end checks against the live site in a browser engine (BROWSER=firefox or
# webkit, or Chrome with BROWSER unset), one share of the check files per job (SHARD of SHARDS). Each file's PASS and FAIL lines are printed with
# its name; the job fails if any check fails, after all its files have run.
set -uo pipefail
URL="${SITE_URL:-https://clipora-6ti.pages.dev/}"
SKIP='^(android|desktop|desktopstart|desktopupdate|hostready|safari)$' # the apps' own checks, which need the apps
# and checks that drive Chromium's own controls (touch and screen emulation, the install prompt) through its
# DevTools connection, which Firefox and WebKit don't have
SKIP_CHROMIUM_ONLY='^(phone|together4|installapp)$'
files=()
for f in tests/e2e/*.mjs; do
  b="$(basename "$f" .mjs)"
  [[ "$b" =~ $SKIP ]] && continue
  [[ "${BROWSER:-chromium}" != chromium && "$b" =~ $SKIP_CHROMIUM_ONLY ]] && continue
  files+=("$b")
done
if [[ -n "${ONLY:-}" ]]; then files=($ONLY); fi
i=0; failed=0
for b in "${files[@]}"; do
  i=$((i + 1))
  (( (i - 1) % SHARDS == SHARD - 1 )) || continue
  echo "::group::$b"
  f="tests/e2e/$b.mjs"; [[ "$b" == */* ]] && f="$b"
  out="$(perl -e "alarm 900; exec @ARGV" node "$f" "$URL" 2>&1)"; code=$?
  echo "$out"
  echo "::endgroup::"
  p=$(grep -c '^PASS' <<<"$out" || true); f=$(grep -c '^FAIL' <<<"$out" || true)
  [[ $code -ne 0 && $f -eq 0 ]] && f=1 && echo "FAIL $b stopped (exit $code): $(grep -m1 -E 'Error|error' <<<"$out" | cut -c1-200)"
  echo "== $b: $p pass, $f fail"
  grep '^FAIL' <<<"$out" | sed "s/^/   $b: /" || true
  (( f > 0 )) && failed=1
done
exit $failed
