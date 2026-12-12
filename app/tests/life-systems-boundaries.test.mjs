import test from "node:test";
import assert from "node:assert/strict";
import { rewardActivity } from "../src/life-systems/activity-economy.mjs";
import { simulateNeeds } from "../src/life-systems/needs-simulation.mjs";
import { applyMeal, mealSuggestion } from "../src/life-systems/feeding-nutrition.mjs";
import { sleepRecovery } from "../src/life-systems/sleep-cycle.mjs";
import { startTraining, finishTraining } from "../src/life-systems/training-session.mjs";
import { recordTrickAttempt, trickLevel } from "../src/life-systems/trick-mastery.mjs";
import { chooseEnrichment } from "../src/life-systems/enrichment-rotation.mjs";
import { buildDailyQuests, completeQuest } from "../src/life-systems/daily-quests.mjs";
import { appendDiary, diaryByDay } from "../src/life-systems/diary-timeline.mjs";
import { addLocalEvent, upcomingEvents } from "../src/life-systems/local-calendar.mjs";
import { rankMemories, pruneMemories } from "../src/life-systems/memory-recall.mjs";

test("activity rewards reject malformed balances and XP overflow", () => {
  assert.throws(() => rewardActivity({ xp: Number.MAX_SAFE_INTEGER, coins: 0 }, "play"), RangeError);
  assert.throws(() => rewardActivity({ xp: -1, coins: 0 }, "play"), TypeError);
  assert.throws(() => rewardActivity({ xp: 0, coins: 1_000_000 }, "play"), TypeError);
});

test("needs simulation rejects negative or non-finite decay rates", () => {
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, { hunger: -1 }), TypeError);
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, { fun: Number.NaN }), TypeError);
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, []), TypeError);
});

test("meal selection rejects inherited object properties rather than treating them as meals", () => {
  assert.throws(() => applyMeal({ hunger: 10, fun: 10 }, "constructor", null, 1_000), TypeError);
  assert.throws(() => applyMeal({ hunger: 10, fun: 10 }, "__proto__", null, 1_000), TypeError);
});

test("meal actions reject out-of-range needs and invalid timestamps", () => {
  assert.throws(() => applyMeal({ hunger: 101, fun: 10 }, "meal", null, 1_000), TypeError);
  assert.throws(() => applyMeal({ hunger: 10, fun: 10 }, "meal", -1, 1_000), TypeError);
  assert.throws(() => mealSuggestion(101), TypeError);
});

test("sleep recovery never repairs an invalid energy value by silently changing it", () => {
  assert.throws(() => sleepRecovery(150, 120), TypeError);
  assert.throws(() => sleepRecovery(-1, 120), TypeError);
});

test("training cannot start above the energy meter maximum", () => {
  assert.throws(() => startTraining({ energy: 101 }, "wave"), TypeError);
});

test("training completion rejects forged or corrupt session durations", () => {
  assert.throws(() => finishTraining({ status: "active", skill: "wave", minutes: -5 }, true), TypeError);
  assert.throws(() => finishTraining({ status: "active", skill: "wave", minutes: 31 }, true), TypeError);
});

test("trick mastery rejects impossible stored success counters", () => {
  assert.throws(() => recordTrickAttempt([{ id: "wave", attempts: 1, successes: 2 }], "wave", true), TypeError);
});

test("trick mastery rejects duplicate stored identities", () => {
  const duplicate = [
    { id: "wave", attempts: 1, successes: 1 },
    { id: "wave", attempts: 1, successes: 0 },
  ];
  assert.throws(() => recordTrickAttempt(duplicate, "wave", true), TypeError);
  assert.throws(() => trickLevel(101), TypeError);
});

test("enrichment rotation rejects an empty usable candidate pool", () => {
  assert.throws(() => chooseEnrichment([], [null, {}, { id: "" }], { fun: 10 }, 0), TypeError);
});

test("enrichment rotation still falls back to valid recent activities when all are recent", () => {
  const chosen = chooseEnrichment([{ activity: "ball" }], [{ id: "ball" }], { fun: 10 }, 0);
  assert.equal(chosen.activity.id, "ball");
});

test("daily quests reject impossible calendar dates", () => {
  assert.throws(() => buildDailyQuests("2026-02-30"), TypeError);
  assert.throws(() => buildDailyQuests("2026-13-01"), TypeError);
});

test("quest completion rejects duplicate IDs that could make reward selection ambiguous", () => {
  const quests = buildDailyQuests("2026-12-12");
  assert.throws(() => completeQuest([quests[0], { ...quests[0] }], quests[0].id), TypeError);
});

test("diary grouping rejects invalid timestamps with a controlled validation error", () => {
  assert.throws(() => diaryByDay([{ createdAt: Number.NaN }]), TypeError);
});

test("diary deduplication does not suppress an event after the clock moves backwards", () => {
  const event = { title: "Play", detail: "Ball time" };
  const entries = appendDiary([], event, 5_000);
  assert.equal(appendDiary(entries, event, 1_000).length, 2);
});

test("calendar rejects blank event titles after trimming", () => {
  assert.throws(() => addLocalEvent([], {
    id: "blank-title",
    title: "   ",
    startsAt: "2026-12-12T10:00:00Z",
  }), TypeError);
});

test("calendar refuses to query malformed persisted events", () => {
  assert.throws(() => upcomingEvents([{ id: "broken", title: "Bad date", startsAt: "not-a-date" }], 0), TypeError);
});

test("memory ranking rejects non-finite creation timestamps", () => {
  assert.throws(() => rankMemories([{ text: "garden", createdAt: Number.NaN }], "garden"), TypeError);
});

test("memory pruning rejects malformed records rather than sorting NaN timestamps", () => {
  assert.throws(() => pruneMemories([{ text: "memory", createdAt: Number.POSITIVE_INFINITY }]), TypeError);
});

test("valid domain boundaries remain accepted", () => {
  assert.equal(rewardActivity({ xp: 0, coins: 999_997 }, "play", 1).coins, 999_999);
  assert.equal(simulateNeeds({ hunger: 50 }, 0, { hunger: 0 }).hunger, 50);
  assert.equal(applyMeal({ hunger: 90, fun: 99 }, "treat", null, 1_000).needs.hunger, 95);
  assert.equal(sleepRecovery(99, 120).energy, 100);
  assert.equal(finishTraining(startTraining({ energy: 50 }, "wave", 10), true).xp, 20);
  assert.equal(recordTrickAttempt([], "wave", true)[0].mastery, 100);
  assert.equal(buildDailyQuests("2026-02-28").length, 3);
  assert.equal(addLocalEvent([], { id: "ok", title: "Walk", startsAt: "2026-12-12T10:00:00Z" }).length, 1);
  assert.equal(rankMemories([{ text: "garden", createdAt: 1 }], "garden").length, 1);
});
