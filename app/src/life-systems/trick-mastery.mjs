const MAX_TRICK_HISTORY = 200;
function validateTricks(tricks) {
  if (!Array.isArray(tricks) || tricks.length > MAX_TRICK_HISTORY) throw new TypeError("trick history must be a bounded array");
  const ids = new Set();
  for (const trick of tricks) {
    if (!trick || typeof trick !== "object" || Array.isArray(trick)
      || typeof trick.id !== "string" || !trick.id.trim() || trick.id !== trick.id.trim() || trick.id.length > 128
      || !Number.isSafeInteger(trick.attempts) || trick.attempts < 0
      || !Number.isSafeInteger(trick.successes) || trick.successes < 0
      || trick.successes > trick.attempts
      || (Object.hasOwn(trick, "mastery") && (!Number.isFinite(trick.mastery) || trick.mastery < 0 || trick.mastery > 100))
      || ids.has(trick.id)) {
      throw new TypeError("invalid trick history");
    }
    ids.add(trick.id);
  }
}
export function recordTrickAttempt(tricks, id, success) {
  if (typeof id !== "string" || !id.trim() || id !== id.trim() || id.length > 128 || typeof success !== "boolean") {
    throw new TypeError("invalid trick attempt");
  }
  validateTricks(tricks);
  const map = new Map(tricks.map((trick) => [trick.id, { ...trick }]));
  const trick = map.get(id) ?? { id, attempts: 0, successes: 0, mastery: 0 };
  if (!map.has(id) && map.size >= MAX_TRICK_HISTORY) throw new Error("trick history is full");
  if (trick.attempts === Number.MAX_SAFE_INTEGER || (success && trick.successes === Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("trick history counter would overflow");
  }
  trick.attempts += 1;
  if (success) trick.successes += 1;
  trick.mastery = Math.min(100, Math.round(trick.successes / trick.attempts * 100));
  map.set(id, trick);
  return [...map.values()];
}
export function trickLevel(mastery) {
  if (!Number.isFinite(mastery) || mastery < 0 || mastery > 100) throw new TypeError("invalid mastery");
  return mastery >= 90 ? "mastered" : mastery >= 60 ? "confident" : mastery >= 25 ? "learning" : "new";
}
