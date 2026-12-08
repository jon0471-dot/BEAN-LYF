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

test("Android does not bundle or launch the Windows Python executable", () => {
  assert.deepEqual(androidConfig.bundle.resources, []);
  assert.ok(rustSource.includes("#[cfg(desktop)]"));
  assert.match(rustSource, /let ai_worker\\s*=\\s*launch_ai_worker/);
  assert.ok(rustSource.includes("#[cfg(not(desktop))]"));
  assert.match(rustSource, /let ai_worker:\\s*Option<AiChild>\\s*=\\s*None/);
});

test("desktop floating-window commands have non-desktop compile-safe counterparts", () => {
  const commands = [
    ["fn", "set_companion_always_on_top"],
    ["async fn", "open_companion_window"],
    ["fn", "open_main_window"],
    ["fn", "close_companion_window"]
  ];
  for (const [kind, name] of commands) {
    for (const platform of ["desktop", "not(desktop)"]) {
      const marker = "#[cfg(" + platform + ")]\\n#[tauri::command]";
      const markerIndex = rustSource.indexOf(marker);
      assert.notEqual(markerIndex, -1, "missing " + platform + " command marker for " + name);
      const signature = kind.replace(/\\s+/g, "\\\\s+") + "\\\\s+" + name + "\\\\s*\\\\(";
      assert.match(rustSource.slice(markerIndex, markerIndex + 240), new RegExp(signature));
    }
  }
  assert.ok(rustSource.includes("#[cfg(desktop)]"));
  assert.match(rustSource, /let builder = builder\\.on_window_event/);
});

test("mobile development binds Vite to the network only when Tauri supplies a mobile host", () => {
  assert.ok(viteConfig.includes("const devHost = process.env.TAURI_DEV_HOST;"));
  assert.ok(viteConfig.includes('host: devHost || "127.0.0.1"'));
  assert.ok(viteConfig.includes("hmr: devHost"));
  assert.ok(viteConfig.includes("host: devHost,\n          port: 1421"));
});


test("phone navigation keeps key destinations visible and exposes remaining pages in More", () => {
  assert.ok(mainSource.includes("const mobilePrimaryNav"));
  assert.ok(mainSource.includes('class="mobile-nav"'));
  assert.ok(mainSource.includes('class="mobile-more-panel"'));
  for (const page of ["home", "create", "companions", "pet-life"]) {
    assert.ok(mainSource.includes('id: "' + page + '"') || mainSource.includes('data-page="' + page + '"'));
  }
  for (const page of ["creator-studio", "my-characters", "riishe", "pet-home", "collection", "ai-team", "library", "settings"]) {
    assert.ok(mainSource.includes('id: "' + page + '"'));
  }
  assert.ok(styles.includes("@media (max-width: 680px)"));
  assert.ok(styles.includes("env(safe-area-inset-bottom)"));
  assert.ok(styles.includes(".sidebar { display: none; }"));
});

test("Windows GUI subsystem metadata is applied only to Windows release builds", () => {
  assert.ok(entrySource.includes('#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]'));
  assert.ok(!entrySource.includes('#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]'));
});
