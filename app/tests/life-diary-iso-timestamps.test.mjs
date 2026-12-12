import test from "node:test";
import assert from "node:assert/strict";
import { appendDiary, diaryByDay } from "../src/life-systems/diary-timeline.mjs";
test("diary grouping accepts ISO timestamps stored by Pet Life", () => {
  const groups = diaryByDay([{ id: "iso", title: "Walk", detail: "Park", createdAt: "2026-12-12T10:00:00.000Z" }]);
  assert.equal(groups["2026-12-12"].length, 1);
});
test("diary grouping continues to accept numeric legacy timestamps", () => {
  assert.equal(Object.keys(diaryByDay([{ createdAt: Date.UTC(2026, 11, 12) }])).length, 1);
});
test("diary refuses oversized histories before appending or grouping", () => {
  const rows = Array.from({ length: 91 }, (_, i) => ({ id: `id-${i}`, createdAt: i }));
  assert.throws(() => diaryByDay(rows), /bounded array/);
  assert.throws(() => appendDiary(rows, { title: "Walk", detail: "Park" }, 1000), /bounded array/);
});
test("diary still handles duplicate suppression for numeric and ISO entries", () => {
  const first = [{ id: "one", title: "Walk", detail: "Park", createdAt: "2026-12-12T10:00:00.000Z" }];
  assert.equal(appendDiary(first, { id: "two", title: "Walk", detail: "Park" }, Date.parse("2026-12-12T10:00:30Z")).length, 1);
});
