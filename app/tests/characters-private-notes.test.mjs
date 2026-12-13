import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/characters-private-notes.mjs";
test("saved-character private notes are separately stored and bounded", () => {
  assert.equal(panel.id, "characters-private-notes");
  assert.deepEqual(panel.pages, ["my-characters"]);
  assert.match(panel.render(), /maxlength="4000"/);
  assert.match(panel.render(), /Save notes locally/);
});
