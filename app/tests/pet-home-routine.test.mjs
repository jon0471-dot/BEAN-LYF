import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/pet-home-routine.mjs";
test("Pet Home routine panel contains a dated and bounded daily checklist", () => {
  assert.equal(panel.id, "pet-home-routine");
  assert.deepEqual(panel.pages, ["pet-home"]);
  assert.match(panel.render(), /Morning hello/);
  assert.match(panel.render(), /Evening wind-down/);
});
