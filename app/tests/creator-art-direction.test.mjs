import test from "node:test";
import assert from "node:assert/strict";
import panel from "../src/workflow-panels/creator-art-direction.mjs";
test("LAXII art direction panel offers bounded 2D visual moods", () => {
  assert.equal(panel.id, "creator-art-direction");
  assert.deepEqual(panel.pages, ["creator-studio"]);
  assert.match(panel.render(), /soft pastel/);
  assert.match(panel.render(), /cel shaded/);
  assert.match(panel.render(), /data-art-build/);
});
