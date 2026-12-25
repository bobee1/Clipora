#!/usr/bin/env bash
# Runs android.mjs against the test build on the Android emulator (GitHub Actions, android.yml).
set -euo pipefail
APK="$1"
adb wait-for-device
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
echo "WebView: $(adb shell dumpsys webviewupdate | grep -m1 -i 'Current WebView package' || true)"
adb install -r -g "$APK"
adb logcat -c
# what the app and its WebView said, in the log, if a check fails
trap 'echo "--- the phone'"'"'s log ---"; adb logcat -d -v brief | grep -iE "clipora|chromium|cr_|AndroidRuntime|FATAL|lowmemory|lmkd|ActivityManager: (Process|Kill)" | tail -250' EXIT
ANDROID=1 node tests/e2e/android.mjs | tee "$RUNNER_TEMP/android.log"
if grep -q '^FAIL' "$RUNNER_TEMP/android.log"; then exit 1; fi

# Step 141: the release build, signed with the release key (or, before the key is added, a key made for this check
# only). It installs and opens; it isn't debuggable; a newer build signed with the
# same key installs over it, keeping the app; and the test build, signed with another key, can't.
if [ -n "${RELEASE_APK:-}" ]; then
  pass() { echo "PASS $1"; }
  fail() { echo "FAIL $1"; FAILED=1; }
  FAILED=0
  PKG=app.clipora.editor
  adb uninstall "$PKG" >/dev/null || true
  out="$(adb install "$RELEASE_APK" 2>&1 || true)"; [[ "$out" == *Success* ]] && pass "the release build installs ($(basename "$RELEASE_APK"))" || fail "the release build installs: $out"
  code1="$(adb shell dumpsys package "$PKG" | grep -m1 -o 'versionCode=[0-9]*')"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 8
  pid="$(adb shell pidof "$PKG" | tr -d '\r' || true)"
  top="$(adb shell dumpsys activity activities | grep -m1 topResumedActivity)"
  [[ -n "$pid" && "$top" == *"$PKG/.MainActivity"* ]] && pass "and opens Clipora ($code1)" || fail "and opens Clipora (pid '$pid', $top)"
  # (the emulator's own system makes every WebView inspectable, so the app's flag is what's checked)
  ra="$(adb shell run-as "$PKG" id 2>&1 || true)"
  if adb shell dumpsys package "$PKG" | grep -m1 'pkgFlags=' | grep -q DEBUGGABLE || [[ "$ra" == *uid=* ]]; then fail "it is a test build ($ra)"; else pass "it isn't a test build: its files and WebView are closed to other tools"; fi
  out="$(adb install -r "$RELEASE_NEXT_APK" 2>&1 || true)"
  code2="$(adb shell dumpsys package "$PKG" | grep -m1 -o 'versionCode=[0-9]*')"
  [[ "$out" == *Success* && "$code2" != "$code1" ]] && pass "a newer build with the same key installs over it ($code1 to $code2)" || fail "a newer build with the same key installs over it: $out ($code1, $code2)"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 6
  top="$(adb shell dumpsys activity activities | grep -m1 topResumedActivity)"
  [[ "$top" == *"$PKG/.MainActivity"* ]] && pass "and the updated app opens" || fail "and the updated app opens ($top)"
  out="$(adb install -r -d "$APK" 2>&1 || true)"
  [[ "$out" == *INSTALL_FAILED_UPDATE_INCOMPATIBLE* ]] && pass "a build signed with another key can't replace it" || fail "a build signed with another key can't replace it: $out"
  [[ "$FAILED" == 0 ]]
fi
