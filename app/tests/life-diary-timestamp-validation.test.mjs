import test from "node:test";
import assert from "node:assert/strict";
import { appendDiary, diaryByDay } from "../src/life-systems/diary-timeline.mjs";

test("diary grouping rejects invalid timestamps with a controlled error", () => {
  assert.throws(() => diaryByDay([{ createdAt: Number.NaN }]), TypeError);
  assert.throws(() => diaryByDay([{ createdAt: -1 }]), TypeError);
});

test("diary appends a distinct event when the clock moves backwards", () => {
  const event = { title: "Play", detail: "Ball time" };
  const first = appendDiary([], event, 5000);
  assert.equal(appendDiary(first, event, 1000).length, 2);
});

test("diary requires a safe ID and bounded event timestamps", () => {
  assert.throws(() => appendDiary([], { id: 42, title: "Play", detail: "Ball" }, 1000), TypeError);
  assert.throws(() => appendDiary([], { title: "Play", detail: "Ball" }, -1), TypeError);
});

test("nearby duplicate diary events remain coalesced", () => {
  const event = { title: "Play", detail: "Ball time" };
  const first = appendDiary([], event, 5000);
  assert.equal(appendDiary(first, event, 6000).length, 1);
});

test("diary preserves timestamp-only legacy rows when grouping", () => {
  assert.equal(Object.keys(diaryByDay([{ createdAt: Date.UTC(2026, 0, 1) }])).length, 1);
});

test("diary rejects duplicate IDs while allowing legacy rows without IDs", () => {
  assert.throws(() => appendDiary(
    [{ id: "same", title: "Old", detail: "Old", createdAt: 1000 }],
    { id: "same", title: "New", detail: "New" },
    2000,
  ), TypeError);
});
