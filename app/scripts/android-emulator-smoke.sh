#!/usr/bin/env bash
set -euo pipefail

workspace="$GITHUB_WORKSPACE"
if [[ -z "$workspace" ]]; then
  printf 'GITHUB_WORKSPACE must be set by the emulator runner\n' >&2
  exit 1
fi

apk_dir="$workspace/android-emulator-apk"
evidence_dir="$workspace/emulator-evidence"
CAPTURED_XML=""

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
adb logcat -c
adb shell am start -W -n ai.bean.lyf/.MainActivity
sleep 7
adb logcat -d -b crash > "$evidence_dir/crash-startup.txt"
adb logcat -d -b main -b system > "$evidence_dir/launch.txt"
grep -E 'panicked|bean.lyf|FATAL EXCEPTION|failed to run app|rust.*panic|SIGABRT|fatal signal|failed to start' "$evidence_dir/launch.txt" | tail -n 60 || true
head -n 40 "$evidence_dir/crash-startup.txt"

wait_for_app_foreground() {
  local app_pid activity_state foreground_activity
  for attempt in $(seq 1 6); do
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

screen_size="$(adb shell wm size | tr -d '\r' | sed -nE 's/.*Physical size: ([0-9]+x[0-9]+).*/\1/p' | tail -n 1)"
if [[ -z "$screen_size" ]]; then
  printf 'Could not read the Android emulator display size.\n' >&2
  adb shell wm size >&2 || true
  exit 1
fi
IFS=x read -r screen_width screen_height <<< "$screen_size"
if [[ ! "$screen_width" =~ ^[0-9]+$ || ! "$screen_height" =~ ^[0-9]+$ ]]; then
  printf 'Invalid Android emulator display size: %s\n' "$screen_size" >&2
  exit 1
fi
printf 'Android emulator display: %sx%s\n' "$screen_width" "$screen_height" > "$evidence_dir/display-size.txt"

capture_app_ui_state() {
  local state_name="$1"
  local remote_xml="/sdcard/bean-lyf-${state_name}.xml"
  local dump_log="$evidence_dir/uiautomator-${state_name}-last-attempt.txt"
  local local_xml="$evidence_dir/window-${state_name}.xml"
  local ready_file="$evidence_dir/ui-hierarchy-${state_name}-ready.txt"
  local screenshot="$evidence_dir/bean-lyf-${state_name}.png"

  # Android UIAutomator currently exposes the Tauri WebView as one root node,
  # not its individual HTML controls. Require an app-owned WebView root, then
  # save the screenshot used to verify each actual navigation state.
  for attempt in $(seq 1 30); do
    adb shell rm -f "$remote_xml" >/dev/null 2>&1 || true
    adb shell uiautomator dump "$remote_xml" > "$dump_log" 2>&1 || true

    if adb pull "$remote_xml" "$local_xml" >/dev/null 2>&1 \
      && [[ -s "$local_xml" ]] \
      && grep -Fq 'package="ai.bean.lyf"' "$local_xml" \
      && grep -Fq 'class="android.webkit.WebView"' "$local_xml"; then
      if grep -Eiq "isn.t responding|not responding|keeps stopping|has stopped" "$local_xml"; then
        printf 'The captured Android UI contains an Android application error dialog.\n' >&2
        return 1
      fi
      printf 'uiautomator_attempt=%s\npackage=ai.bean.lyf\nwebview_root=true\n' "$attempt" > "$ready_file"
      adb exec-out screencap -p > "$screenshot"
      test -s "$screenshot"
      if [[ "$state_name" == "home" ]]; then
        cp "$local_xml" "$evidence_dir/window.xml"
        cp "$ready_file" "$evidence_dir/ui-hierarchy-ready.txt"
        # The screenshot already has the canonical Home evidence path.
      fi
      printf 'Captured %s app screen after UI hierarchy attempt %s.\n' "$state_name" "$attempt"
      return 0
    fi

    sleep 2
  done

  printf 'BEAN LYF did not expose an app-owned WebView hierarchy for state "%s" within 60 seconds.\n' "$state_name" >&2
  cat "$dump_log" >&2 || true
  return 1
}

tap_viewport_ratio() {
  local label="$1"
  local x_ratio="$2"
  local y_ratio="$3"
  local x y

  x="$(awk -v ratio="$x_ratio" -v dimension="$screen_width" 'BEGIN { printf "%d", ratio * dimension }')"
  y="$(awk -v ratio="$y_ratio" -v dimension="$screen_height" 'BEGIN { printf "%d", ratio * dimension }')"
  if (( x <= 0 || y <= 0 || x >= screen_width || y >= screen_height )); then
    printf 'Calculated tap for "%s" is outside the display: %s,%s\n' "$label" "$x" "$y" >&2
    return 1
  fi

  printf 'Tapping %s at viewport ratio %s,%s (%s,%s px).\n' "$label" "$x_ratio" "$y_ratio" "$x" "$y"
  adb shell input tap "$x" "$y"
  sleep 2
}

assert_screen_changed() {
  local previous="$1"
  local current="$2"
  local label="$3"
  local previous_hash current_hash

  previous_hash="$(sha256sum "$previous" | awk '{print $1}')"
  current_hash="$(sha256sum "$current" | awk '{print $1}')"
  if [[ "$previous_hash" == "$current_hash" ]]; then
    printf 'Screen did not visibly change after %s.\n' "$label" >&2
    return 1
  fi
}

wait_for_app_foreground

# Home CTA anchor: the mainline API-35 Pixel 2 screenshot puts its center near
# 78.3% width / 49.1% height. Bottom-nav anchors are centered in their five
# equal-width columns, with More in the fifth column.
capture_app_ui_state "home"
tap_viewport_ratio "Home Create companion action" 0.783 0.491
capture_app_ui_state "create"
assert_screen_changed "$evidence_dir/bean-lyf-home.png" "$evidence_dir/bean-lyf-create.png" "opening Create"

tap_viewport_ratio "Home bottom navigation" 0.10 0.96
capture_app_ui_state "home-return"
assert_screen_changed "$evidence_dir/bean-lyf-create.png" "$evidence_dir/bean-lyf-home-return.png" "returning Home"

tap_viewport_ratio "More bottom navigation" 0.89 0.96
capture_app_ui_state "more"
assert_screen_changed "$evidence_dir/bean-lyf-home-return.png" "$evidence_dir/bean-lyf-more.png" "opening More"

# More opens above the bottom navigation; Settings is the final entry in the
# scrollable workspace list. This ratio is relative to the reported display.
tap_viewport_ratio "Settings entry in More panel" 0.65 0.90
capture_app_ui_state "settings"
assert_screen_changed "$evidence_dir/bean-lyf-more.png" "$evidence_dir/bean-lyf-settings.png" "opening Settings"

activity_state="$(adb shell dumpsys activity activities 2>/dev/null | tr -d '\r' || true)"
foreground_activity="$(printf '%s\n' "$activity_state" | grep -E '(mResumedActivity|topResumedActivity|mFocusedActivity).*ai\.bean\.lyf/' | tail -n 1 || true)"
if [[ -z "$foreground_activity" ]]; then
  printf 'BEAN LYF lost foreground before navigation evidence was complete.\n' >&2
  exit 1
fi

printf 'BEAN LYF completed Home → Create → Home → More → Settings navigation offline.\n'
