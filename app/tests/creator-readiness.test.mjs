import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/creator-readiness.mjs";
test("Create Studio readiness panel is registered and presents a live completeness state", () => {
  assert.equal(panel.id, "creator-readiness");
  assert.deepEqual(panel.pages, ["creator-studio"]);
  assert.equal(typeof panel.mount, "function");
  assert.match(panel.render(), /data-readiness-progress/);
  assert.match(panel.render(), /does not save or submit/);
});
