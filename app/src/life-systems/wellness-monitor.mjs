const NEED_FIELDS = ["hunger", "energy", "fun", "cleanliness"];
function validTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0 && Number.isFinite(new Date(value).getTime());
}
export function assessWellness(needs, updatedAt, now = Date.now()) {
  if (!needs || typeof needs !== "object" || Array.isArray(needs)
    || NEED_FIELDS.some((field) => !Number.isFinite(needs[field]) || needs[field] < 0 || needs[field] > 100)
    || !validTimestamp(updatedAt) || !validTimestamp(now)) {
    throw new TypeError("invalid wellness snapshot");
  }
  const clockRollback = now < updatedAt;
  const effectiveNow = Math.max(now, updatedAt);
  const lowNeeds = NEED_FIELDS.filter((field) => needs[field] < 20);
  const stale = effectiveNow - updatedAt > 86400000;
  return Object.freeze({
    status: lowNeeds.length ? "needs-attention" : stale ? "check-in-due" : "steady",
    lowNeeds,
    stale,
    clockRollback,
    medicalAdvice: false,
  });
}
export function wellnessMessage(report) {
  if (!report || !["needs-attention", "check-in-due", "steady"].includes(report.status)) {
    throw new TypeError("invalid wellness report");
  }
  return report.status === "needs-attention" ? "A few everyday needs could use care."
    : report.status === "check-in-due" ? "It has been a while since the last check-in."
      : "Everyday needs look steady.";
}
