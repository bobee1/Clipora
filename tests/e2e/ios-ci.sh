#!/usr/bin/env bash
# Step 142: runs Clipora's iPhone app on an iPhone simulator (GitHub Actions, ios.yml). The test build runs
# ios-selfcheck.js in its page and writes what it finds to its Library/selfcheck.log; this reads that log and the
# files the app saved in its Documents folder (the Files app's On My iPhone > Clipora).
set -euo pipefail
APP="$1"
OUT="${OUT_DIR:-$RUNNER_TEMP/ios-e2e}"
mkdir -p "$OUT"
PKG=app.clipora.editor
FAILED=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1"; FAILED=1; }
# the newest iPhone the machine has (iOS 17 or later)
UDID="$(xcrun simctl list devices available -j | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices;
  const all = Object.entries(d).filter(([rt]) => /iOS-(1[7-9]|[2-9][0-9])/.test(rt)).flatMap(([rt, list]) => list.filter((x) => /^iPhone/.test(x.name)).map((x) => ({ ...x, rt })));
  all.sort((a, b) => (a.rt < b.rt ? 1 : a.rt > b.rt ? -1 : 0));
  if (!all.length) process.exit(1);
  console.log(all[0].udid);
  console.error(`simulator: ${all[0].name}, ${all[0].rt.replace(/.*SimRuntime\./, "")}`);
')"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
DATA="$(xcrun simctl get_app_container "$UDID" "$PKG" data)"
mkdir -p "$DATA/Library"
cp "$(dirname "$0")/ios-selfcheck.js" "$DATA/Library/selfcheck.js"
rm -f "$DATA/Library/selfcheck.log"
SIMCTL_CHILD_CLIPORA_SELFCHECK=1 xcrun simctl launch "$UDID" "$PKG"
LOG="$DATA/Library/selfcheck.log"
for i in $(seq 1 1200); do
  [[ -f "$LOG" ]] && grep -q '^DONE' "$LOG" && break
  (( i % 60 == 0 )) && xcrun simctl io "$UDID" screenshot "$OUT/ios-$((i / 60)).png" >/dev/null 2>&1 || true
  sleep 1
done
xcrun simctl io "$UDID" screenshot "$OUT/ios-end.png" >/dev/null 2>&1 || true
if [[ -f "$LOG" ]]; then cat "$LOG"; else echo "(no log)"; fi
grep -q '^DONE' "$LOG" 2>/dev/null || fail "the self-check finished within 20 minutes"
grep -q '^FAIL' "$LOG" 2>/dev/null && FAILED=1
# what the app saved, as the Files app sees it
DOCS="$DATA/Documents"
ls -l "$DOCS" || true
mp4="$(ls "$DOCS"/*.mp4 2>/dev/null | head -1 || true)"
if [[ -n "$mp4" ]] && [[ "$(dd if="$mp4" bs=1 skip=4 count=4 2>/dev/null)" == ftyp ]] && (( $(stat -f %z "$mp4") > 50000 )); then
  pass "the video is in the app's Clipora folder in Files ($(basename "$mp4"), $(( $(stat -f %z "$mp4") / 1024 )) KB)"
else fail "the video is in the app's Clipora folder in Files (${mp4:-none})"; fi
proj="$(ls "$DOCS"/*.clipora 2>/dev/null | head -1 || true)"
if [[ -n "$proj" ]] && [[ "$(dd if="$proj" bs=1 count=2 2>/dev/null)" == PK ]]; then pass "and the project file ($(basename "$proj"))"; else fail "and the project file (${proj:-none})"; fi
[[ -z "$(ls "$DOCS"/selfcheck* 2>/dev/null)" ]] && pass "the check's own files stay out of the Files app" || fail "the check's own files stay out of the Files app"
xcrun simctl spawn "$UDID" log show --last 20m --style compact --predicate 'process == "App" AND (messageType == error OR messageType == fault)' 2>/dev/null | tail -40 || true
[[ "$FAILED" == 0 ]]
