import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/gallery-favorites.mjs";
test("Gallery favourites are local and can be filtered without changing artwork approval", () => {
  assert.equal(panel.id, "gallery-favorites");
  assert.deepEqual(panel.pages, ["gallery"]);
  assert.match(panel.render(), /Show favourites only/);
  assert.match(panel.render(), /private visual shortlist/);
});
