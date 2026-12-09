#!/usr/bin/env bash
set -euo pipefail

target="${1:-}"
case "$target" in
  aarch64|x86_64) ;;
  *)
    printf 'Usage: %s <aarch64|x86_64>\n' "$0" >&2
    exit 2
    ;;
esac

command=(npm run android:build:apk --prefix app -- --debug --target "$target")
max_attempts=3

for ((attempt = 1; attempt <= max_attempts; attempt++)); do
  log_file="$(mktemp "${TMPDIR:-/tmp}/bean-lyf-android-gradle.XXXXXX")"
  printf 'Building Android %s APK (attempt %s/%s)\n' "$target" "$attempt" "$max_attempts"

  set +e
  "${command[@]}" 2>&1 | tee "$log_file"
  status=${PIPESTATUS[0]}
  set -e

  if (( status == 0 )); then
    rm -f "$log_file"
    exit 0
  fi

  if ! grep -Eiq 'received status code 429|HTTP[[:space:]]+429|Too Many Requests' "$log_file"; then
    printf 'Android %s build failed for a reason other than HTTP 429; not retrying.\n' "$target" >&2
    rm -f "$log_file"
    exit "$status"
  fi

  rm -f "$log_file"
  if (( attempt == max_attempts )); then
    printf 'Android %s build still received HTTP 429 after %s attempts.\n' "$target" "$max_attempts" >&2
    exit "$status"
  fi

  delay=$((attempt * 20))
  printf 'Maven Central throttled the Gradle request (HTTP 429); retrying in %s seconds.\n' "$delay" >&2
  sleep "$delay"
done
