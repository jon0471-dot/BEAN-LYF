import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/gallery-review-priority.mjs";
test("Gallery review priority supports pending, approved and alphabetical ordering", () => {
  assert.equal(panel.id, "gallery-review-priority");
  assert.deepEqual(panel.pages, ["gallery"]);
  assert.match(panel.render(), /Most pending proposals/);
  assert.match(panel.render(), /Approved portraits first/);
});
