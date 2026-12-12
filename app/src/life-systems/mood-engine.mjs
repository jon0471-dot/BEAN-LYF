const NEED_FIELDS = ["hunger", "energy", "fun", "cleanliness"];
const CARE_HINTS = Object.freeze({
  sleepy: "Offer a quiet rest.", hungry: "Offer a meal.", bored: "Try a short play session.",
  messy: "Offer a grooming activity.", joyful: "Celebrate a happy moment.",
  content: "Spend a calm moment together.",
});
export function deriveMood(needs, previous = "content") {
  if (!needs || typeof needs !== "object" || Array.isArray(needs)
    || NEED_FIELDS.some((key) => !Number.isFinite(needs[key]) || needs[key] < 0 || needs[key] > 100)
    || typeof previous !== "string") throw new TypeError("complete needs between 0 and 100 required");
  const low = NEED_FIELDS.filter((key) => needs[key] < 20);
  const mood = needs.energy < 20 ? "sleepy" : needs.hunger < 20 ? "hungry"
    : needs.fun < 20 ? "bored" : needs.cleanliness < 20 ? "messy"
      : NEED_FIELDS.every((key) => needs[key] >= 75) ? "joyful" : "content";
  return Object.freeze({ mood, reason: low.length ? low[0] : "needs-balanced", changed: mood !== previous, priority: low.length });
}
export function moodCareHint(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)
    || typeof result.mood !== "string" || !Object.hasOwn(CARE_HINTS, result.mood)) {
    throw new TypeError("valid mood result required");
  }
  return CARE_HINTS[result.mood];
}
