#!/usr/bin/env bash
set -euo pipefail

apk="${1:-}"
aapt="${2:-}"
abi="${3:-arm64}"

if [[ -z "$apk" || ! -f "$apk" ]]; then
  printf 'APK not found: %s\n' "$apk" >&2
  exit 2
fi
if [[ -z "$aapt" || ! -x "$aapt" ]]; then
  printf 'Android aapt tool is not executable: %s\n' "$aapt" >&2
  exit 2
fi
case "$abi" in
  arm64|x86_64) ;;
  *)
    printf 'Unsupported ABI label: %s\n' "$abi" >&2
    exit 2
    ;;
esac

dump="$("$aapt" dump permissions "$apk")"
permissions="$(printf '%s\n' "$dump" | grep -E "^[[:space:]]*uses-permission(-sdk-[0-9]+)?:" | sed -nE "s/.*name=['\"]([^'\"]+)['\"].*/\1/p" | sort -u)"
if [[ -z "$permissions" ]]; then
  printf 'No Android permission declarations were extracted from %s\n' "$apk" >&2
  printf '%s\n' "$dump" >&2
  exit 1
fi

output_dir="${ANDROID_PERMISSION_AUDIT_DIR:-android-permission-audit}"
mkdir -p "$output_dir"
report="$output_dir/android-permissions-$abi.txt"
{
  printf 'source_commit=%s\n' "${GITHUB_SHA:-unknown}"
  printf 'abi=%s\n' "$abi"
  printf 'apk_file=%s\n' "$apk"
  printf 'apk_sha256=%s\n' "$(sha256sum "$apk" | awk '{print $1}')"
  printf '\npermission_inventory:\n'
  printf '%s\n' "$permissions"
} > "$report"

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    printf '\n### Android %s manifest permission inventory\n' "$abi"
    printf '\n```text\n%s\n```\n' "$permissions"
    printf '\nFull source/APK-bound report: `%s`\n' "$report"
  } >> "$GITHUB_STEP_SUMMARY"
fi
printf 'Recorded Android %s permission inventory in %s\n' "$abi" "$report"
