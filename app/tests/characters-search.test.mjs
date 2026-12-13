import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/characters-search.mjs";
test("My Characters search panel exposes text and subject-kind filtering", () => {
  assert.equal(panel.id, "characters-search");
  assert.deepEqual(panel.pages, ["my-characters"]);
  assert.match(panel.render(), /type="search"/);
  assert.match(panel.render(), /data-character-kind/);
});
