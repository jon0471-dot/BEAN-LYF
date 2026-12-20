import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appRoot = new URL("../", import.meta.url);
const script = readFileSync(new URL("scripts/android-emulator-smoke.sh", appRoot), "utf8");

test("Android emulator acceptance requires BEAN LYF to own the resumed or focused activity", () => {
  assert.ok(script.includes("adb shell dumpsys activity activities"));
  assert.ok(script.includes("(mResumedActivity|topResumedActivity|mFocusedActivity).*ai\\.bean\\.lyf/"));
  assert.ok(script.includes('adb shell pidof ai.bean.lyf'));
  assert.ok(script.includes("did not become the resumed/focused Android activity"));
});

test("Android emulator evidence must identify the BEAN LYF UI and reject system error dialogs", () => {
  assert.ok(script.includes('package="ai.bean.lyf"'));
  assert.ok(script.includes('grep -Eiq "isn.t responding|not responding|keeps stopping|has stopped"'));
  assert.ok(script.includes("lost foreground before navigation evidence was complete"));
});

test("Android emulator failures preserve diagnostics for inspection", () => {
  assert.ok(script.includes("capture_failure_evidence"));
  assert.ok(script.includes("trap 'status=$?"));
  assert.ok(script.includes('adb logcat -d -t 3000'));
  assert.ok(script.includes('adb logcat -b crash -d > "$evidence_dir/logcat-crash.txt"'));
  const start = script.indexOf("adb shell am start -W");
  const startup = script.indexOf('> "$evidence_dir/logcat-startup.txt"');
  assert.ok(start >= 0 && startup > start && startup < script.indexOf("wait_for_app_foreground()"));
  assert.ok(script.includes('dumpsys window windows'));
  assert.ok(script.includes('bean-lyf-failure.png'));
  assert.ok(script.includes('hierarchy-failure.xml'));
});


test("Android emulator starts the app activity directly after the system launcher settles", () => {
  assert.ok(script.includes("sleep 10"));
  assert.ok(script.includes("adb shell am start -W -n ai.bean.lyf/.MainActivity"));
  assert.ok(!script.includes("adb shell monkey -p ai.bean.lyf 1"));
});


test("Android emulator waits for each requested BEAN LYF page before capturing evidence", () => {
  assert.ok(script.includes("capture_app_ui_state()"));
  assert.ok(script.includes("for attempt in $(seq 1 30)"));
  assert.ok(script.includes("uiautomator-${state_name}-last-attempt.txt"));
  assert.ok(script.includes('package="ai.bean.lyf"'));
  assert.ok(script.includes("did not expose an app-owned WebView hierarchy"));
  assert.ok(script.includes("ui-hierarchy-${state_name}-ready.txt"));
  assert.ok(script.includes("ui-hierarchy-ready.txt"));
});


test("Android emulator smoke exercises offline navigation using display-relative taps", () => {
  assert.ok(script.includes("adb shell wm size"));
  assert.ok(script.includes("screen_width"));
  assert.ok(script.includes("screen_height"));
  assert.ok(script.includes("tap_viewport_ratio()"));
  assert.ok(script.includes('adb shell input tap "$x" "$y"'));
  assert.ok(script.includes('tap_viewport_ratio "Home Create companion action" 0.783 0.491'));
  assert.ok(script.includes('tap_viewport_ratio "Home bottom navigation" 0.10 0.96'));
  assert.ok(script.includes('tap_viewport_ratio "More bottom navigation" 0.89 0.96'));
  assert.ok(script.includes('tap_viewport_ratio "Settings entry in More panel" 0.65 0.90'));
  assert.ok(script.includes("assert_screen_changed()"));
  assert.ok(script.includes('class="android.webkit.WebView"'));
  assert.ok(!script.includes('cp "$screenshot" "$evidence_dir/bean-lyf-home.png"'));
  assert.ok(script.includes("BEAN LYF completed Home → Create → Home → More → Settings navigation offline"));
});
