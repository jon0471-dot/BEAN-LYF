import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appRoot = new URL("../", import.meta.url);
const workflow = readFileSync(new URL("../.github/workflows/android-mobile-acceptance.yml", appRoot), "utf8").replace(/\r\n/g, "\n");
const script = readFileSync(new URL("scripts/android-artifact-manifest.sh", appRoot), "utf8");

test("Android workflow records one checksum for each supported debug APK", () => {
  const armBuild = workflow.indexOf("Build ARM64 debug APK");
  const armRecord = workflow.indexOf("Record ARM64 APK SHA-256");
  const armUpload = workflow.indexOf("Upload Android ARM64 debug APK");
  const x86Build = workflow.indexOf("Build x86_64 debug APK for emulator acceptance");
  const x86Record = workflow.indexOf("Record x86_64 APK SHA-256");
  const x86Upload = workflow.indexOf("Upload Android x86_64 emulator APK");
  const manifestUpload = workflow.indexOf("Upload Android APK integrity manifest");

  assert.ok(armBuild < armRecord && armRecord < armUpload);
  assert.ok(x86Build < x86Record && x86Record < x86Upload);
  assert.ok(x86Upload < manifestUpload);
  assert.ok(workflow.includes("name: bean-lyf-android-artifact-manifest"));
  assert.ok(workflow.includes("path: android-artifact-manifest/manifest.txt"));
  assert.ok(workflow.includes("retention-days: 30"));
});

test("Android checksum manifest binds each APK to source SHA, ABI, size and SHA-256", () => {
  assert.match(script, /source_sha="\$\{GITHUB_SHA:-unknown\}"/);
  assert.match(script, /case "\$abi" in\s+arm64\|x86_64/);
  assert.match(script, /Expected exactly one APK/);
  assert.match(script, /sha256sum "\$apk"/);
  assert.match(script, /apk_size_bytes=%s/);
  assert.match(script, /apk_sha256=%s/);
  assert.match(script, /GITHUB_STEP_SUMMARY/);
});
