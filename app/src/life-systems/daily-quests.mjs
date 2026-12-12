const POOL = [["greet","Say hello"],["play","Play together"],["groom","Freshen up"],["train","Practice a trick"],["rest","Take a quiet break"]];
const QUEST_ACTIONS = new Set(POOL.map(([action]) => action));
function validDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}
export function buildDailyQuests(day, seed = 0) {
  if (!validDay(day) || !Number.isSafeInteger(seed)) throw new TypeError("invalid quest date or seed");
  const start = Math.abs(seed) % POOL.length;
  return Array.from({ length: 3 }, (_, index) => {
    const item = POOL[(start + index * 2) % POOL.length];
    return { id: `${day}:${item[0]}`, action: item[0], title: item[1], completed: false, rewardXp: 10 };
  });
}
export function completeQuest(quests, id) {
  if (!Array.isArray(quests) || quests.length > 3 || typeof id !== "string" || !id.trim()) {
    throw new TypeError("invalid quest completion");
  }
  const ids = new Set();
  const actions = new Set();
  for (const quest of quests) {
    if (!quest || typeof quest !== "object" || Array.isArray(quest)
      || typeof quest.id !== "string" || !quest.id.trim() || ids.has(quest.id)
      || !QUEST_ACTIONS.has(quest.action) || actions.has(quest.action)
      || typeof quest.title !== "string" || !quest.title.trim() || quest.title.length > 80
      || !validDay(quest.id.slice(0, 10)) || quest.id !== `${quest.id.slice(0, 10)}:${quest.action}`
      || typeof quest.completed !== "boolean" || !Number.isSafeInteger(quest.rewardXp)
      || quest.rewardXp < 0 || quest.rewardXp > 10) {
      throw new TypeError("invalid quest list");
    }
    ids.add(quest.id);
    actions.add(quest.action);
  }
  let found = false;
  const next = quests.map((quest) => {
    if (quest.id !== id || quest.completed) return quest;
    found = true;
    return { ...quest, completed: true };
  });
  return { quests: next, rewardXp: found ? next.find((quest) => quest.id === id).rewardXp : 0 };
}
