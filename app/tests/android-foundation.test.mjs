import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appRoot = new URL("../", import.meta.url);
const packageJson = JSON.parse(readFileSync(new URL("package.json", appRoot), "utf8"));
const tauriConfig = JSON.parse(readFileSync(new URL("src-tauri/tauri.conf.json", appRoot), "utf8"));
const androidConfig = JSON.parse(readFileSync(new URL("src-tauri/tauri.android.conf.json", appRoot), "utf8"));
const viteConfig = readFileSync(new URL("vite.config.ts", appRoot), "utf8");
const rustSource = readFileSync(new URL("src-tauri/src/lib.rs", appRoot), "utf8");
const entrySource = readFileSync(new URL("src-tauri/src/main.rs", appRoot), "utf8");
const mainSource = readFileSync(new URL("src/main.ts", appRoot), "utf8");
const styles = readFileSync(new URL("src/styles.css", appRoot), "utf8");
const androidWorkflow = readFileSync(new URL("../.github/workflows/android-mobile-acceptance.yml", appRoot), "utf8").replace(/\r\n/g, "\n");
const androidSmokeScript = readFileSync(new URL("scripts/android-emulator-smoke.sh", appRoot), "utf8");
const androidBuildRetryScript = readFileSync(new URL("scripts/android-gradle-build-retry.sh", appRoot), "utf8");

test("Android tasks are exposed without changing dependency versions", () => {
  assert.equal(packageJson.scripts["android:init"], "tauri android init");
  assert.equal(packageJson.scripts["android:icons"], "tauri icon public/branding/bean-lyf-app-icon.png");
  assert.equal(packageJson.scripts["android:dev"], "tauri android dev");
  assert.equal(packageJson.scripts["android:run"], "tauri android run");
  assert.equal(packageJson.scripts["android:build:apk"], "tauri android build --apk");
  assert.equal(packageJson.scripts["android:build:aab"], "tauri android build --aab");
  assert.equal(packageJson.dependencies["@tauri-apps/api"], "^2.0.0");
});

test("Android keeps the existing app identity and uses a phone-sized main window", () => {
  assert.equal(tauriConfig.identifier, "ai.bean.lyf");
  assert.deepEqual(androidConfig.app.windows.map((window) => window.label), ["main"]);
  assert.ok(androidConfig.app.windows[0].minWidth < tauriConfig.app.windows[0].minWidth);
  assert.ok(androidConfig.app.windows[0].minHeight <= tauriConfig.app.windows[0].minHeight);
});

test("Desktop and Android use the native runtime without bundling the Windows Python worker", () => {
  assert.deepEqual(androidConfig.bundle.resources, []);
  assert.doesNotMatch(JSON.stringify(tauriConfig.bundle), /riishe-worker/i);
  assert.doesNotMatch(rustSource, /launch_ai_worker|BEAN_RIISHE_DEV_PYTHON/);
  assert.match(rustSource, /app\.manage\(agent::Runtime::new\(/);
  assert.match(rustSource, /agent::riishe_request,/);
});

test("desktop floating-window commands have non-desktop compile-safe counterparts", () => {
  const compact = rustSource.replace(/\s+/g, " ");
  const commands = [
    ["fn", "set_companion_always_on_top"],
    ["async fn", "open_companion_window"],
    ["fn", "open_main_window"],
    ["fn", "close_companion_window"]
  ];
  for (const [kind, name] of commands) {
    for (const platform of ["desktop", "not(desktop)"]) {
      const expected = "#[cfg(" + platform + ")] #[tauri::command] " + kind + " " + name + "(";
      assert.ok(compact.includes(expected), "missing " + platform + " command implementation for " + name);
    }
  }
  assert.ok(compact.includes("#[cfg(desktop)] let builder = builder.on_window_event"));
});

test("mobile development binds Vite to the network only when Tauri supplies a mobile host", () => {
  assert.ok(viteConfig.includes("const devHost = process.env.TAURI_DEV_HOST;"));
  assert.ok(viteConfig.includes('host: devHost || "127.0.0.1"'));
  assert.ok(viteConfig.includes("hmr: devHost"));
  const compactVite = viteConfig.replace(/\s+/g, " ");
  assert.ok(compactVite.includes("host: devHost, port: 1421"));
});


test("phone navigation exposes the focused five-destination companion workspace", () => {
  assert.ok(mainSource.includes("const navItems"));
  assert.ok(mainSource.includes("const mobilePrimaryNav"));
  assert.ok(mainSource.includes('class="mobile-nav"'));
  assert.ok(mainSource.includes('label: "Create a Companion"'));
  assert.ok(mainSource.includes('label: "My Companions"'));
  assert.ok(mainSource.includes('label:"Pet Manager"'));
  assert.ok(mainSource.includes('id: "settings"'));
  assert.ok(mainSource.includes('if (mobileMoreItems.length)'));
  const navStart = mainSource.indexOf("const navItems:");
  const navEnd = mainSource.indexOf("const hasStudio", navStart);
  const primary = mainSource.slice(navStart, navEnd);
  assert.equal((primary.match(/\{ id: "/g) || []).length, 4);
  assert.ok(!primary.includes("pet-life"));
  assert.ok(!primary.includes("ai-team"));
  assert.ok(styles.includes("@media (max-width: 680px)"));
  assert.ok(styles.includes("env(safe-area-inset-bottom)"));
  assert.ok(styles.includes(".sidebar { display: none; }"));
});

test("Windows GUI subsystem metadata is applied only to Windows release builds", () => {
  const compact = entrySource.replaceAll(" ", "").replaceAll("\n", "").replaceAll("\r", "");
  assert.ok(compact.includes('#![cfg_attr(all(not(debug_assertions),target_os="windows"),windows_subsystem="windows")]'));
  assert.ok(!compact.includes('#![cfg_attr(not(debug_assertions),windows_subsystem="windows")]'));
});

test("Tauri run function exports the generated mobile entry point", () => {
  const compactRust = rustSource.replace(/\s+/g, " ");
  assert.ok(compactRust.includes("#[cfg_attr(mobile, tauri::mobile_entry_point)]"));
  assert.ok(compactRust.includes("#[cfg_attr(mobile, tauri::mobile_entry_point)] pub fn run()"));
});

test("Android emulator smoke runs the standalone Bash script in one process", () => {
  assert.ok(androidWorkflow.includes('script: bash "$GITHUB_WORKSPACE/app/scripts/android-emulator-smoke.sh"'));
  assert.ok(androidWorkflow.includes("working-directory: ${{ github.workspace }}"));
  const emulatorJob = androidWorkflow.split("  android-emulator-smoke:\n")[1];
  assert.ok(emulatorJob, "Android emulator smoke job must exist");
  assert.ok(emulatorJob.includes("uses: actions/checkout@v4"));
  assert.ok(emulatorJob.indexOf("Check out source for the smoke script") < emulatorJob.indexOf("Download x86_64 emulator APK"));
  assert.ok(emulatorJob.includes('script: bash "$GITHUB_WORKSPACE/app/scripts/android-emulator-smoke.sh"'));
  assert.ok(emulatorJob.includes("profile: pixel_2"));
  assert.ok(androidWorkflow.includes("        if: always()"));
  assert.ok(androidWorkflow.includes("          if-no-files-found: warn"));
  assert.ok(androidWorkflow.includes("uses: gradle/actions/setup-gradle@v6"));
  assert.ok(androidWorkflow.includes("cache-provider: basic"));
  const androidInitIndex = androidWorkflow.indexOf("Initialize Tauri Android project");
  const gradleCacheIndex = androidWorkflow.indexOf("Set up Gradle dependency cache");
  const arm64BuildIndex = androidWorkflow.indexOf("Build ARM64 debug APK");
  assert.ok(androidInitIndex < gradleCacheIndex && gradleCacheIndex < arm64BuildIndex);
  assert.ok(androidWorkflow.includes("bash app/scripts/android-gradle-build-retry.sh aarch64"));
  assert.ok(androidWorkflow.includes("bash app/scripts/android-gradle-build-retry.sh x86_64"));
  assert.ok(androidBuildRetryScript.startsWith("#!/usr/bin/env bash"));
  assert.ok(androidBuildRetryScript.includes("max_attempts=3"));
  assert.ok(androidBuildRetryScript.includes("received status code 429"));
  assert.ok(androidBuildRetryScript.includes("Too Many Requests"));
  assert.ok(androidBuildRetryScript.includes("not retrying"));
  assert.ok(androidBuildRetryScript.includes("sleep \"$delay\""));
  assert.ok(androidSmokeScript.startsWith("#!/usr/bin/env bash"));
  assert.ok(androidSmokeScript.includes("set -euo pipefail"));
  assert.ok(androidSmokeScript.includes("mapfile -t apk_files"));
  assert.ok(androidSmokeScript.includes('find "$apk_dir" -type f -iname'));
  assert.ok(androidSmokeScript.includes('adb install --no-streaming -r "$apk"'));
  assert.ok(androidSmokeScript.includes("adb shell svc wifi disable"));
  assert.ok(androidSmokeScript.includes("adb shell svc data disable"));
  assert.ok(androidSmokeScript.includes("adb shell pidof ai.bean.lyf"));
  assert.ok(androidSmokeScript.includes("adb shell am start -W -n ai.bean.lyf/.MainActivity"));
  assert.ok(!androidSmokeScript.includes("adb shell monkey -p ai.bean.lyf 1"));
  assert.ok(androidSmokeScript.includes('adb exec-out screencap -p'));
  assert.ok(androidSmokeScript.includes("uiautomator dump"));
});


test("Android initial shell renders before slow native storage reads complete", () => {
  const startIndex = mainSource.indexOf("async function start(): Promise<void>");
  assert.ok(startIndex >= 0, "startup function must exist");
  const startBody = mainSource.slice(startIndex, mainSource.indexOf("\nwindow.addEventListener(\"bean-open-riishe\"", startIndex));
  const firstRender = startBody.indexOf("renderShell();");
  const firstStorageRead = startBody.indexOf("await refreshData();");
  const finalRender = startBody.lastIndexOf("renderShell();");
  assert.ok(firstRender >= 0 && firstStorageRead > firstRender, "the usable shell must render before storage reads");
  assert.ok(finalRender > firstStorageRead, "local data must refresh the rendered shell after loading");
});
