import test from "node:test";
import assert from "node:assert/strict";
import { buildDailyQuests, completeQuest } from "../src/life-systems/daily-quests.mjs";
test("quest completion rejects lists larger than the generated daily set", () => {
  const quests = buildDailyQuests("2026-12-12");
  assert.throws(() => completeQuest([...quests, { ...quests[0], id: "2026-12-12:greet2" }], quests[0].id), TypeError);
});
test("quest completion requires IDs to match their day and action", () => {
  const quest = buildDailyQuests("2026-12-12")[0];
  assert.throws(() => completeQuest([{ ...quest, id: "2026-12-11:play" }], quest.id), TypeError);
  assert.throws(() => completeQuest([{ ...quest, id: "2026-02-30:greet" }], quest.id), TypeError);
});
test("quest completion rejects duplicate actions even when IDs differ", () => {
  const quest = buildDailyQuests("2026-12-12")[0];
  assert.throws(() => completeQuest([quest, { ...quest, id: "2026-12-12:play", action: quest.action }], quest.id), TypeError);
});
test("valid generated quests still award one time", () => {
  const quest = buildDailyQuests("2026-12-12")[0];
  const first = completeQuest([quest], quest.id);
  assert.equal(first.rewardXp, 10);
  assert.equal(completeQuest(first.quests, quest.id).rewardXp, 0);
});
