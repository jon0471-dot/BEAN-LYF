const MOODS = new Set(["happy","calm","curious","tired","sad","excited","worried"]);
const ACTIVITIES = new Set(["idle","greeting","playing","eating","resting","training"]);
export function resolveExpressionCue({mood="calm",activity="idle",energy=50} = {}) {
  if (!MOODS.has(mood) || !ACTIVITIES.has(activity)) throw new Error("unsupported expression state");
  if (!Number.isFinite(energy) || energy < 0 || energy > 100) throw new Error("energy must be between 0 and 100");
  if (activity === "resting" || energy < 15) return "rest-soft";
  if (activity === "greeting") return "greeting-bright";
  if (activity === "playing" || mood === "excited") return "play-delighted";
  if (activity === "eating") return "content";
  return ({happy:"smile",calm:"neutral-warm",curious:"curious-look",tired:"sleepy",sad:"gentle",worried:"reassuring"})[mood];
}
