import test from "node:test";
import assert from "node:assert/strict";
import { addLocalEvent, upcomingEvents } from "../src/life-systems/local-calendar.mjs";

test("calendar rejects blank titles and invalid identities", () => {
  assert.throws(() => addLocalEvent([], { id: "x", title: "   ", startsAt: "2026-12-12T10:00:00Z" }), TypeError);
  assert.throws(() => addLocalEvent([], { id: " ", title: "Walk", startsAt: "2026-12-12T10:00:00Z" }), TypeError);
});

test("calendar rejects malformed persisted events before query sorting", () => {
  assert.throws(() => upcomingEvents([{ id: "x", title: "Broken", startsAt: "not-a-date" }], 0), TypeError);
});

test("calendar rejects malformed existing records before adding new records", () => {
  assert.throws(() => addLocalEvent([{ id: "x", title: "Bad", startsAt: "invalid" }], { id: "y", title: "Walk", startsAt: "2026-12-12" }), TypeError);
});

test("calendar still deduplicates and orders valid events", () => {
  let events = addLocalEvent([], { id: "later", title: "Later", startsAt: "2026-12-13T10:00:00Z" });
  events = addLocalEvent(events, { id: "earlier", title: "Earlier", startsAt: "2026-12-12T10:00:00Z" });
  assert.equal(events[0].id, "earlier");
  assert.equal(addLocalEvent(events, { id: "earlier", title: "Other", startsAt: "2026-12-14" }).length, 2);
});

test("calendar rejects impossible dates and non-string timestamps", () => {
  assert.throws(() => addLocalEvent([], { id: "bad-day", title: "Bad day", startsAt: "2026-02-30" }), TypeError);
  assert.throws(() => addLocalEvent([], { id: "number-date", title: "Numeric", startsAt: 1797062400000 }), TypeError);
});

test("calendar rejects non-string event kind and unsafe query timestamps", () => {
  assert.throws(() => addLocalEvent([], { id: "kind", title: "Kind", startsAt: "2026-12-12", kind: 42 }), TypeError);
  assert.throws(() => upcomingEvents([], Number.NaN), TypeError);
});
