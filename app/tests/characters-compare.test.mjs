import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/characters-compare.mjs";
test("My Characters comparison limits selection to two profiles", () => {
  assert.equal(panel.id, "characters-compare");
  assert.deepEqual(panel.pages, ["my-characters"]);
  assert.match(panel.render(), /up to two cards/);
  assert.match(panel.render(), /data-character-compare-output/);
});
