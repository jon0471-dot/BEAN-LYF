#!/usr/bin/env bash
set -euo pipefail

workspace="${GITHUB_WORKSPACE:?GITHUB_WORKSPACE must be set by the emulator runner}"
apk_dir="$workspace/android-emulator-apk"
evidence_dir="$workspace/emulator-evidence"

printf 'Workspace: %s\n' "$workspace"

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
adb shell monkey -p ai.bean.lyf 1

started=false
for attempt in $(seq 1 30); do
  pid="$(adb shell pidof ai.bean.lyf || true)"
  if [[ -n "$pid" ]]; then
    started=true
    break
  fi
  sleep 2
done

mkdir -p "$evidence_dir"
if [[ "$started" != true ]]; then
  adb logcat -d -t 2000 > "$evidence_dir/logcat-startup-failure.txt" || true
  printf 'BEAN LYF did not remain running after launch with Wi-Fi and mobile data disabled.\n' >&2
  exit 1
fi

adb exec-out screencap -p > "$evidence_dir/bean-lyf-home.png"
adb shell uiautomator dump /sdcard/bean-lyf-window.xml >/dev/null
adb pull /sdcard/bean-lyf-window.xml "$evidence_dir/window.xml"
test -s "$evidence_dir/bean-lyf-home.png"
test -s "$evidence_dir/window.xml"
