const cap = (value) => Math.max(0, Math.min(100, value));
const GAINS = Object.freeze({
  greet: 1, pet: 2, feed: 2, play: 3, train: 2, comfort: 3, neglect: -1,
});

function validTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0
    && Number.isFinite(new Date(value).getTime());
}

export function applyBondEvent(bond, event, at = Date.now()) {
  if (!Object.hasOwn(GAINS, event) || !Number.isFinite(bond) || bond < 0 || bond > 100
    || !validTimestamp(at)) {
    throw new TypeError("invalid bond event");
  }
  const score = cap(bond + GAINS[event]);
  return Object.freeze({
    score,
    tier: score >= 80 ? "soulmate" : score >= 55 ? "close" : score >= 25 ? "growing" : "new",
    event,
    recordedAt: at,
  });
}

export function bondMilestone(score) {
  if (!Number.isFinite(score) || score < 0 || score > 100) throw new TypeError("invalid score");
  return [25, 55, 80].filter((threshold) => score >= threshold).at(-1) ?? 0;
}
