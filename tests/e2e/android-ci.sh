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
! grep -q '^FAIL' "$RUNNER_TEMP/android.log"
