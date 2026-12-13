import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/creator-specialist-handoff.mjs";
test("specialist hand-off panel is available only in Create Studio", () => {
  assert.equal(panel.id, "creator-specialist-handoff");
  assert.deepEqual(panel.pages, ["creator-studio"]);
  assert.match(panel.render(), /Build hand-off pack/);
  assert.match(panel.render(), /does not invoke an AI service/);
});
