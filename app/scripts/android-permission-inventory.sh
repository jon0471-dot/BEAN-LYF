#!/usr/bin/env bash
set -euo pipefail

apk="${1:-}"
aapt="${2:-}"
abi="${3:-arm64}"
build_variant="${4:-debug}"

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
case "$build_variant" in
  debug|release) ;;
  *)
    printf 'Unsupported Android build variant: %s (expected debug or release)\n' "$build_variant" >&2
    exit 2
    ;;
esac

# Record package and SDK metadata from the APK itself so a debug inventory
# cannot be mistaken for the release manifest during owner sign-off.
badging="$("$aapt" dump badging "$apk")"
package_name="$(printf '%s\n' "$badging" | sed -nE "s/^package: name='([^']+)'.*/\1/p" | head -n 1)"
target_sdk="$(printf '%s\n' "$badging" | sed -nE "s/^targetSdkVersion:'([0-9]+)'$/\1/p" | head -n 1)"

if [[ "$package_name" != "ai.bean.lyf" ]]; then
  printf 'Unexpected Android package name in %s: %s\n' "$apk" "${package_name:-missing}" >&2
  exit 1
fi
if [[ ! "$target_sdk" =~ ^[0-9]+$ ]]; then
  printf 'Could not determine a numeric target SDK from aapt badging output for %s\n' "$apk" >&2
  printf '%s\n' "$badging" >&2
  exit 1
fi

dump="$("$aapt" dump permissions "$apk")"
permissions="$(printf '%s\n' "$dump" | grep -E "^[[:space:]]*uses-permission(-sdk-[0-9]+)?: " | sed -nE "s/.*name=['\"]([^'\"]+)['\"].*/\1/p" | sort -u)"
if [[ -z "$permissions" ]]; then
  printf 'No Android permission declarations were extracted from %s\n' "$apk" >&2
  printf '%s\n' "$dump" >&2
  exit 1
fi

output_dir="${ANDROID_PERMISSION_AUDIT_DIR:-android-permission-audit}"
mkdir -p "$output_dir"
report="$output_dir/android-permissions-$abi-$build_variant.txt"
apk_sha256="$(sha256sum "$apk" | awk '{print $1}')"
{
  printf 'source_commit=%s\n' "${GITHUB_SHA:-unknown}"
  printf 'abi=%s\n' "$abi"
  printf 'build_variant=%s\n' "$build_variant"
  printf 'package_name=%s\n' "$package_name"
  printf 'target_sdk=%s\n' "$target_sdk"
  printf 'apk_file=%s\n' "$apk"
  printf 'apk_sha256=%s\n' "$apk_sha256"
  printf '\npermission_inventory:\n'
  printf '%s\n' "$permissions"
} > "$report"

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    printf '\n### Android %s %s manifest permission inventory (target SDK %s)\n' "$abi" "$build_variant" "$target_sdk"
    printf '\nPackage: `%s` · APK SHA-256: `%s`\n' "$package_name" "$apk_sha256"
    printf '\n```text\n%s\n```\n' "$permissions"
    printf '\nFull source/APK-bound report: `%s`\n' "$report"
  } >> "$GITHUB_STEP_SUMMARY"
fi
printf 'Recorded Android %s %s permission inventory (target SDK %s) in %s\n' "$abi" "$build_variant" "$target_sdk" "$report"
