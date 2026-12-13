import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/pet-home-play-goals.mjs";
test("Pet Home play goal is explicitly a manual personal tracker", () => {
  assert.equal(panel.id, "pet-home-play-goals");
  assert.deepEqual(panel.pages, ["pet-home"]);
  assert.match(panel.render(), /Log a play session/);
  assert.match(panel.render(), /does not fabricate or change Pet Life activity records/);
});
