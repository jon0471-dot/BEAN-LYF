import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/pet-home-memory-pinboard.mjs";
test("Pet Home memory pinboard sets a small local note limit", () => {
  assert.equal(panel.id, "pet-home-memory-pinboard");
  assert.deepEqual(panel.pages, ["pet-home"]);
  assert.match(panel.render(), /maxlength="180"/);
  assert.match(panel.render(), /20 pinned notes/);
});
