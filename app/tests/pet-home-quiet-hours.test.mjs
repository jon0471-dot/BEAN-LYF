import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/pet-home-quiet-hours.mjs";
test("Pet Home quiet hours clearly state that they are a stored preference only", () => {
  assert.equal(panel.id, "pet-home-quiet-hours");
  assert.deepEqual(panel.pages, ["pet-home"]);
  assert.match(panel.render(), /type="time"/);
  assert.match(panel.render(), /does not yet mute audio/);
});
