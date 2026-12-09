import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appRoot = new URL("../", import.meta.url);
const workflow = readFileSync(new URL("../.github/workflows/android-mobile-acceptance.yml", appRoot), "utf8").replace(/\r\n/g, "\n");
const script = readFileSync(new URL("scripts/android-permission-inventory.sh", appRoot), "utf8");

test("Android permission inventory runs against the ARM64 APK before upload", () => {
  const build = workflow.indexOf("Build ARM64 debug APK");
  const inventory = workflow.indexOf("Inventory Android APK manifest permissions");
  const apkUpload = workflow.indexOf("Upload Android ARM64 debug APK");
  assert.ok(build < inventory && inventory < apkUpload);
  assert.ok(workflow.includes('android-permission-inventory.sh app/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk'));
  assert.ok(workflow.includes('"$ANDROID_HOME/build-tools/35.0.0/aapt" arm64 debug'));
  assert.ok(workflow.includes("android-permissions-arm64-debug.txt"));
});

test("permission report records package, build variant, target SDK, source SHA, ABI and APK hash", () => {
  assert.match(script, /"\$aapt" dump badging "\$apk"/);
  assert.match(script, /"\$aapt" dump permissions "\$apk"/);
  assert.match(script, /targetSdkVersion:/);
  assert.match(script, /package_name=%s/);
  assert.match(script, /build_variant=%s/);
  assert.match(script, /target_sdk=%s/);
  assert.match(script, /source_commit=%s/);
  assert.match(script, /abi=%s/);
  assert.match(script, /apk_sha256=%s/);
  assert.match(script, /sort -u/);
  assert.match(script, /android-permissions-\$abi-\$build_variant\.txt/);
  assert.match(workflow, /name: bean-lyf-android-permission-inventory/);
  assert.match(workflow, /retention-days: 30/);
});

test("permission inventory only labels supported build variants", () => {
  assert.match(script, /debug\|release/);
  assert.match(script, /Unsupported Android build variant/);
  assert.match(script, /Unexpected Android package name/);
});
