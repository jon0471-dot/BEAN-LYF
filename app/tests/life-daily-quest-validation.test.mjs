import test from "node:test";
import assert from "node:assert/strict";
import { buildDailyQuests, completeQuest } from "../src/life-systems/daily-quests.mjs";

test("daily quest builder rejects impossible calendar dates", () => {
  assert.throws(() => buildDailyQuests("2026-02-30"), TypeError);
  assert.throws(() => buildDailyQuests("2026-13-01"), TypeError);
});

test("daily quest completion rejects duplicate quest IDs", () => {
  const quests = buildDailyQuests("2026-12-12");
  assert.throws(() => completeQuest([quests[0], { ...quests[0] }], quests[0].id), TypeError);
});

test("daily quest completion rejects invalid reward and completion values", () => {
  const quests = buildDailyQuests("2026-12-12");
  assert.throws(() => completeQuest([{ ...quests[0], rewardXp: -1 }], quests[0].id), TypeError);
  assert.throws(() => completeQuest([{ ...quests[0], completed: "yes" }], quests[0].id), TypeError);
});

test("valid quest reward is paid only once", () => {
  const quest = buildDailyQuests("2026-12-12")[0];
  const first = completeQuest([quest], quest.id);
  assert.equal(first.rewardXp, 10);
  assert.equal(completeQuest(first.quests, quest.id).rewardXp, 0);
});

test("quest completion rejects tampered high-value rewards and unknown actions", () => {
  const quest = buildDailyQuests("2026-12-12")[0];
  assert.throws(() => completeQuest([{ ...quest, rewardXp: 100000 }], quest.id), TypeError);
  assert.throws(() => completeQuest([{ ...quest, action: "mint-coins" }], quest.id), TypeError);
});
