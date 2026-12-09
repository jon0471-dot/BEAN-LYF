#!/usr/bin/env bash
set -euo pipefail

abi="${1:-}"
apk_root="${2:-}"
case "$abi" in
  arm64|x86_64) ;;
  *)
    printf 'Usage: %s <arm64|x86_64> <apk-output-directory>\n' "$0" >&2
    exit 2
    ;;
esac
if [[ -z "$apk_root" || ! -d "$apk_root" ]]; then
  printf 'APK output directory does not exist: %s\n' "$apk_root" >&2
  exit 2
fi

mapfile -t apk_files < <(find "$apk_root" -type f -iname '*.apk' -print | sort)
if [[ "${#apk_files[@]}" -ne 1 ]]; then
  printf 'Expected exactly one APK for %s in %s; found %s\n' "$abi" "$apk_root" "${#apk_files[@]}" >&2
  find "$apk_root" -maxdepth 8 -print >&2
  exit 1
fi

apk="${apk_files[0]}"
manifest_dir="${ANDROID_ARTIFACT_MANIFEST_DIR:-android-artifact-manifest}"
manifest="$manifest_dir/manifest.txt"
mkdir -p "$manifest_dir"

source_sha="${GITHUB_SHA:-unknown}"
workspace="${GITHUB_WORKSPACE:-.}"
apk_relative="$apk"
if [[ "$apk" == "$workspace/"* ]]; then
  apk_relative="${apk#"$workspace"/}"
fi
apk_sha="$(sha256sum "$apk" | awk '{print $1}')"
apk_bytes="$(wc -c < "$apk" | tr -d ' ')"
if [[ ! -s "$manifest" ]]; then
  printf 'source_commit=%s\n' "$source_sha" > "$manifest"
fi
{
  printf 'abi=%s\n' "$abi"
  printf 'apk_file=%s\n' "$apk_relative"
  printf 'apk_size_bytes=%s\n' "$apk_bytes"
  printf 'apk_sha256=%s\n\n' "$apk_sha"
} >> "$manifest"

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    printf '\n### Android %s APK integrity\n' "$abi"
    printf '\n- File: `%s`\n- Size: %s bytes\n- SHA-256: `%s`\n' "$apk" "$apk_bytes" "$apk_sha"
  } >> "$GITHUB_STEP_SUMMARY"
fi
printf 'Recorded %s APK: %s (%s bytes) SHA-256 %s\n' "$abi" "$apk" "$apk_bytes" "$apk_sha"
