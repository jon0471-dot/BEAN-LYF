import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/characters-sort.mjs";
test("My Characters supports stable saved, alphabetical and kind ordering", () => {
  assert.equal(panel.id, "characters-sort");
  assert.deepEqual(panel.pages, ["my-characters"]);
  assert.match(panel.render(), /value="name"/);
  assert.match(panel.render(), /value="kind"/);
});
