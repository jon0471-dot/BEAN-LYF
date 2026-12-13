import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/pet-home-room-planner.mjs";
test("Pet Home room planner is a checklist and does not claim to place furniture", () => {
  assert.equal(panel.id, "pet-home-room-planner");
  assert.deepEqual(panel.pages, ["pet-home"]);
  assert.match(panel.render(), /Add to plan/);
  assert.match(panel.render(), /separate from actual room placement/);
});
