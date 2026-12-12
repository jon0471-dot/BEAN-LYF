import test from "node:test";
import assert from "node:assert/strict";
import { addLocalEvent, upcomingEvents } from "../src/life-systems/local-calendar.mjs";
test("calendar rejects duplicate IDs already present in persisted state", () => {
  const duplicate = [
    { id: "walk", title: "Walk", startsAt: "2026-12-12T10:00:00Z" },
    { id: "walk", title: "Walk again", startsAt: "2026-12-13T10:00:00Z" },
  ];
  assert.throws(() => upcomingEvents(duplicate, 0), /duplicate event identities/);
  assert.throws(() => addLocalEvent(duplicate, { id: "new", title: "New", startsAt: "2026-12-14T10:00:00Z" }), /duplicate event identities/);
});
test("calendar rejects non-canonical IDs and timezone-less date-time strings", () => {
  assert.throws(() => addLocalEvent([], { id: " walk ", title: "Walk", startsAt: "2026-12-12T10:00:00Z" }), TypeError);
  assert.throws(() => addLocalEvent([], { id: "walk", title: "Walk", startsAt: "2026-12-12T10:00:00" }), TypeError);
});
test("calendar accepts canonical date-only and explicit-offset date-time values", () => {
  assert.equal(addLocalEvent([], { id: "day", title: "Day", startsAt: "2026-12-12" }).length, 1);
  assert.equal(addLocalEvent([], { id: "offset", title: "Offset", startsAt: "2026-12-12T10:00:00+05:30" }).length, 1);
});
