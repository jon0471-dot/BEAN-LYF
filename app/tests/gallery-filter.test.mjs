import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/gallery-filter.mjs";
test("Gallery filters distinguish pending, approved and empty portrait states", () => {
  assert.equal(panel.id, "gallery-filter");
  assert.deepEqual(panel.pages, ["gallery"]);
  assert.match(panel.render(), /value="pending"/);
  assert.match(panel.render(), /value="approved"/);
  assert.match(panel.render(), /value="empty"/);
});
