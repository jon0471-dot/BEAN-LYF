import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/characters-favorites.mjs";
test("My Characters favourites are a separate local shortlist", () => {
  assert.equal(panel.id, "characters-favorites");
  assert.deepEqual(panel.pages, ["my-characters"]);
  assert.match(panel.render(), /Show favourites only/);
  assert.match(panel.render(), /data-favorites-count/);
});
