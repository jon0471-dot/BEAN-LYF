import test from "node:test";
import assert from "node:assert/strict";
import { assessWellness, wellnessMessage } from "../src/life-systems/wellness-monitor.mjs";
const healthy = { hunger: 80, energy: 80, fun: 80, cleanliness: 80 };
test("wellness handles a device clock rollback without rejecting the snapshot", () => {
  const result = assessWellness(healthy, 20_000, 10_000);
  assert.equal(result.status, "steady");
  assert.equal(result.stale, false);
  assert.equal(result.clockRollback, true);
  assert.equal(wellnessMessage(result), "Everyday needs look steady.");
});
test("wellness still detects stale check-ins when the clock is current", () => {
  const result = assessWellness(healthy, 1_000, 90000000);
  assert.equal(result.status, "check-in-due");
  assert.equal(result.clockRollback, false);
});
test("wellness still prioritizes low needs over stale check-in status", () => {
  const result = assessWellness({ ...healthy, hunger: 10 }, 1_000, 90000000);
  assert.equal(result.status, "needs-attention");
});
