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
  assert.ok(script.includes('package="ai\\.bean\\.lyf"'));
  assert.ok(script.includes('grep -Eiq "isn.t responding|not responding|keeps stopping|has stopped"'));
  assert.ok(script.includes("lost foreground before the acceptance evidence was captured"));
});

test("Android emulator failures preserve diagnostics for inspection", () => {
  assert.ok(script.includes("capture_failure_evidence"));
  assert.ok(script.includes("trap 'status=$?"));
  assert.ok(script.includes('adb logcat -d -t 3000'));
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
  assert.ok(script.includes('package="ai\\.bean\\.lyf"'));
  assert.ok(script.includes("did not expose the expected"));
  assert.ok(script.includes("ui-hierarchy-${state_name}-ready.txt"));
  assert.ok(script.includes("ui-hierarchy-ready.txt"));
});


test("Android emulator smoke uses semantic clickable controls for mobile navigation", () => {
  assert.ok(script.includes("tap_app_control()"));
  assert.ok(script.includes("python3 -"));
  assert.ok(script.includes('adb shell input tap "$x" "$y"'));
  assert.ok(script.includes('capture_app_ui_state "create" "THE FIRST HELLO"'));
  assert.ok(script.includes('tap_app_control "⌂ Home"'));
  assert.ok(script.includes('tap_app_control "More pages"'));
  assert.ok(script.includes('capture_app_ui_state "more" "MORE WORKSPACE"'));
  assert.ok(script.includes('tap_app_control "Settings"'));
  assert.ok(script.includes('capture_app_ui_state "settings" "LOCAL STORAGE"'));
  assert.ok(script.includes("The More panel remained open after navigating to Settings"));
  assert.ok(script.includes("BEAN LYF completed Home → Create → Home → More → Settings navigation offline"));
});
