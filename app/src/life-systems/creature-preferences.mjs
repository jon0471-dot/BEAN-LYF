const MAX_PREFERENCE_SIGNALS = 200;
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function normalizeScores(value) {
  if (value === undefined) return Object.create(null);
  if (!isRecord(value) || Object.keys(value).length > MAX_PREFERENCE_SIGNALS) {
    throw new TypeError("invalid preference scores");
  }
  const scores = Object.create(null);
  for (const [key, score] of Object.entries(value)) {
    if (!key.trim() || key !== key.trim() || key.length > 120 || !Number.isFinite(score) || score < 0) {
      throw new TypeError("invalid preference score");
    }
    scores[key] = score;
  }
  return scores;
}
export function recordPreference(profile, signal, weight = 1) {
  if (!isRecord(profile) || typeof signal !== "string" || !signal.trim()
    || signal !== signal.trim() || signal.length > 120
    || !Number.isFinite(weight) || weight <= 0 || weight > 10) {
    throw new TypeError("invalid preference signal");
  }
  const scores = normalizeScores(profile.scores);
  if (!Object.hasOwn(scores, signal) && Object.keys(scores).length >= MAX_PREFERENCE_SIGNALS) {
    throw new Error("preference signal history is full");
  }
  const next = (scores[signal] ?? 0) + weight;
  if (!Number.isFinite(next)) throw new RangeError("preference score would overflow");
  scores[signal] = next;
  const topPreferences = Object.entries(scores)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 5).map(([name]) => name);
  return Object.freeze({ scores, topPreferences });
}
export function preferenceWeight(profile, signal) {
  if (!isRecord(profile?.scores) || typeof signal !== "string"
    || !Object.hasOwn(profile.scores, signal) || !Number.isFinite(profile.scores[signal])) return 0;
  return profile.scores[signal];
}
