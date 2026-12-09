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

capture_app_ui_state() {
  local state_name="$1"
  local expected_text="$2"
  local remote_xml="/sdcard/bean-lyf-${state_name}.xml"
  local dump_log="$evidence_dir/uiautomator-${state_name}-last-attempt.txt"
  local local_xml="$evidence_dir/window-${state_name}.xml"
  local ready_file="$evidence_dir/ui-hierarchy-${state_name}-ready.txt"
  local screenshot="$evidence_dir/bean-lyf-${state_name}.png"

  # The Activity can be resumed before WebView finishes loading the local
  # frontend. Retry until the requested app page is visible in its own hierarchy.
  for attempt in $(seq 1 30); do
    adb shell rm -f "$remote_xml" >/dev/null 2>&1 || true
    adb shell uiautomator dump "$remote_xml" > "$dump_log" 2>&1 || true

    if adb pull "$remote_xml" "$local_xml" >/dev/null 2>&1 \
      && [[ -s "$local_xml" ]] \
      && grep -Fq 'package="ai.bean.lyf"' "$local_xml" \
      && grep -Fq -- "$expected_text" "$local_xml"; then
      if grep -Eiq "isn.t responding|not responding|keeps stopping|has stopped" "$local_xml"; then
        printf 'The captured Android UI contains an Android application error dialog.\n' >&2
        return 1
      fi
      printf 'uiautomator_attempt=%s\nexpected_text=%s\n' "$attempt" "$expected_text" > "$ready_file"
      adb exec-out screencap -p > "$screenshot"
      test -s "$screenshot"
      CAPTURED_XML="$local_xml"
      if [[ "$state_name" == "home" ]]; then
        cp "$local_xml" "$evidence_dir/window.xml"
        cp "$ready_file" "$evidence_dir/ui-hierarchy-ready.txt"
        cp "$screenshot" "$evidence_dir/bean-lyf-home.png"
      fi
      printf 'Captured %s page after UI hierarchy attempt %s.\n' "$state_name" "$attempt"
      return 0
    fi

    sleep 2
  done

  printf 'BEAN LYF did not expose the expected "%s" UI content for state "%s" within 60 seconds.\n' "$expected_text" "$state_name" >&2
  cat "$dump_log" >&2 || true
  return 1
}

tap_app_control() {
  local label="$1"
  local hierarchy="$2"
  local coordinates
  coordinates="$(python3 - "$hierarchy" "$label" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

xml_path, wanted_text = sys.argv[1], sys.argv[2]
root = ET.parse(xml_path).getroot()
for node in root.iter("node"):
    if node.attrib.get("text") != wanted_text:
        continue
    if node.attrib.get("clickable") != "true" or node.attrib.get("enabled") != "true":
        continue
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    if not match:
        continue
    left, top, right, bottom = map(int, match.groups())
    print((left + right) // 2, (top + bottom) // 2)
    raise SystemExit(0)

raise SystemExit(f"No enabled clickable app control found with text: {wanted_text}")
PY
)"
  local x y
  read -r x y <<< "$coordinates"
  printf 'Tapping app control "%s" at %s,%s.\n' "$label" "$x" "$y"
  adb shell input tap "$x" "$y"
  sleep 1
}

wait_for_app_foreground

# Prove the first screen is visible, then exercise the core mobile navigation
# using clickable controls surfaced by Android's accessibility hierarchy.
capture_app_ui_state "home" "A NEW KIND OF DESKTOP COMPANION"
tap_app_control "Create your companion →" "$evidence_dir/window-home.xml"
capture_app_ui_state "create" "THE FIRST HELLO"

tap_app_control "⌂ Home" "$evidence_dir/window-create.xml"
capture_app_ui_state "home-return" "A NEW KIND OF DESKTOP COMPANION"

tap_app_control "More pages" "$evidence_dir/window-home-return.xml"
capture_app_ui_state "more" "MORE WORKSPACE"

tap_app_control "Settings" "$evidence_dir/window-more.xml"
capture_app_ui_state "settings" "LOCAL STORAGE"
if grep -Fq "MORE WORKSPACE" "$CAPTURED_XML"; then
  printf 'The More panel remained open after navigating to Settings.\n' >&2
  exit 1
fi

activity_state="$(adb shell dumpsys activity activities 2>/dev/null | tr -d '\r' || true)"
foreground_activity="$(printf '%s\n' "$activity_state" | grep -E '(mResumedActivity|topResumedActivity|mFocusedActivity).*ai\.bean\.lyf/' | tail -n 1 || true)"
if [[ -z "$foreground_activity" ]]; then
  printf 'BEAN LYF lost foreground before navigation evidence was complete.\n' >&2
  exit 1
fi

printf 'BEAN LYF completed Home → Create → Home → More → Settings navigation offline.\n'
