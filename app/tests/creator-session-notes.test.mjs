import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/creator-session-notes.mjs";
test("Create Studio session notes are bounded and explicitly local", () => {
  assert.equal(panel.id, "creator-session-notes");
  assert.deepEqual(panel.pages, ["creator-studio"]);
  assert.match(panel.render(), /maxlength="4000"/);
  assert.match(panel.render(), /Save notes on this device/);
});
