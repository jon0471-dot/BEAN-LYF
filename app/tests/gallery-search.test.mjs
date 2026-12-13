import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/gallery-search.mjs";
test("Gallery search exposes a text-first filter", () => {
  assert.equal(panel.id, "gallery-search");
  assert.deepEqual(panel.pages, ["gallery"]);
  assert.match(panel.render(), /type="search"/);
  assert.match(panel.render(), /artwork prompt/);
});
