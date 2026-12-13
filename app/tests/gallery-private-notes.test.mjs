import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/gallery-private-notes.mjs";
test("Gallery curator notes are local and separate from approval state", () => {
  assert.equal(panel.id, "gallery-private-notes");
  assert.deepEqual(panel.pages, ["gallery"]);
  assert.match(panel.render(), /maxlength="3000"/);
  assert.match(panel.render(), /Save note locally/);
});
