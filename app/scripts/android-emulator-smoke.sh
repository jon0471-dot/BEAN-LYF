#!/usr/bin/env bash
set -euo pipefail

workspace="$GITHUB_WORKSPACE"
if [[ -z "$workspace" ]]; then
  printf 'GITHUB_WORKSPACE must be set by the emulator runner\n' >&2
  exit 1
fi

apk_dir="$workspace/android-emulator-apk"
evidence_dir="$workspace/emulator-evidence"

mkdir -p "$evidence_dir"
printf 'Workspace: %s\n' "$workspace"

capture_failure_evidence() {
  local status="$1"
  if [[ "$status" -eq 0 ]]; then
    return 0
  fi

  set +e
  printf 'Capturing Android failure diagnostics (exit %s).\n' "$status" >&2
  adb logcat -d -t 3000 > "$evidence_dir/logcat-failure.txt" 2>&1
  adb shell dumpsys activity activities > "$evidence_dir/activity-failure.txt" 2>&1
  adb shell dumpsys window windows > "$evidence_dir/window-manager-failure.txt" 2>&1
  adb exec-out screencap -p > "$evidence_dir/bean-lyf-failure.png" 2>/dev/null
  adb shell uiautomator dump /sdcard/bean-lyf-failure.xml >/dev/null 2>&1
  adb pull /sdcard/bean-lyf-failure.xml "$evidence_dir/hierarchy-failure.xml" >/dev/null 2>&1
}
trap 'status=$?; trap - EXIT; capture_failure_evidence "$status"; exit "$status"' EXIT

if [[ ! -d "$apk_dir" ]]; then
  printf 'Android emulator APK directory is missing: %s\n' "$apk_dir" >&2
  exit 1
fi

mapfile -t apk_files < <(find "$apk_dir" -type f -iname '*.apk' -print | sort)
if [[ "${#apk_files[@]}" -ne 1 ]]; then
  printf 'Expected exactly one emulator APK in %s; found %s\n' "$apk_dir" "${#apk_files[@]}" >&2
  find "$apk_dir" -maxdepth 8 -print >&2
  exit 1
fi

apk="${apk_files[0]}"
if [[ ! -s "$apk" ]]; then
  printf 'The downloaded emulator APK is empty: %s\n' "$apk" >&2
  exit 1
fi

printf 'Installing emulator APK: %s\n' "$apk"
adb install --no-streaming -r "$apk"
adb shell svc wifi disable
adb shell svc data disable
# Let Android finish settling its launcher after install before starting the app directly.
sleep 10
adb shell am start -W -n ai.bean.lyf/.MainActivity

wait_for_app_foreground() {
  local app_pid activity_state foreground_activity
  for attempt in $(seq 1 45); do
    app_pid="$(adb shell pidof ai.bean.lyf 2>/dev/null | tr -d '\r' || true)"
    activity_state="$(adb shell dumpsys activity activities 2>/dev/null | tr -d '\r' || true)"
    foreground_activity="$(printf '%s\n' "$activity_state" | grep -E '(mResumedActivity|topResumedActivity|mFocusedActivity).*ai\.bean\.lyf/' | tail -n 1 || true)"

    if [[ -n "$app_pid" && -n "$foreground_activity" ]]; then
      sleep 3
      activity_state="$(adb shell dumpsys activity activities 2>/dev/null | tr -d '\r' || true)"
      foreground_activity="$(printf '%s\n' "$activity_state" | grep -E '(mResumedActivity|topResumedActivity|mFocusedActivity).*ai\.bean\.lyf/' | tail -n 1 || true)"
      if [[ -n "$foreground_activity" ]]; then
        printf '%s\n' "$foreground_activity" > "$evidence_dir/foreground-activity.txt"
        return 0
      fi
    fi
    sleep 2
  done

  printf 'BEAN LYF did not become the resumed/focused Android activity.\n' >&2
  printf '%s\n' "$activity_state" | tail -n 80 >&2
  return 1
}

wait_for_app_foreground

adb exec-out screencap -p > "$evidence_dir/bean-lyf-home.png"
adb shell uiautomator dump /sdcard/bean-lyf-window.xml >/dev/null
adb pull /sdcard/bean-lyf-window.xml "$evidence_dir/window.xml" >/dev/null
test -s "$evidence_dir/bean-lyf-home.png"
test -s "$evidence_dir/window.xml"

if ! grep -Eq 'package="ai\.bean\.lyf"' "$evidence_dir/window.xml"; then
  printf 'The captured Android UI hierarchy does not belong to BEAN LYF (ai.bean.lyf).\n' >&2
  exit 1
fi

if grep -Eiq "isn.t responding|not responding|keeps stopping|has stopped" "$evidence_dir/window.xml"; then
  printf 'The captured Android UI contains an Android application error dialog.\n' >&2
  exit 1
fi

activity_state="$(adb shell dumpsys activity activities 2>/dev/null | tr -d '\r' || true)"
foreground_activity="$(printf '%s\n' "$activity_state" | grep -E '(mResumedActivity|topResumedActivity|mFocusedActivity).*ai\.bean\.lyf/' | tail -n 1 || true)"
if [[ -z "$foreground_activity" ]]; then
  printf 'BEAN LYF lost foreground before the acceptance evidence was captured.\n' >&2
  exit 1
fi

printf 'BEAN LYF is foregrounded and its own Android UI hierarchy was captured.\n'
