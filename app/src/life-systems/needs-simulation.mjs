const clamp = (value) => Math.max(0, Math.min(100, value));
const NEED_FIELDS = ["hunger", "energy", "fun", "cleanliness"];
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validateRates(rates) {
  if (!isRecord(rates) || Object.keys(rates).some((field) => !NEED_FIELDS.includes(field))) {
    throw new TypeError("invalid need decay rates");
  }
  for (const field of NEED_FIELDS) {
    if (Object.hasOwn(rates, field) && (!Number.isFinite(rates[field]) || rates[field] < 0)) {
      throw new TypeError(`invalid ${field} decay rate`);
    }
  }
}
function readNeed(needs, field) {
  if (!Object.hasOwn(needs, field)) return 50;
  const value = needs[field];
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new TypeError(`invalid ${field} meter`);
  }
  return value;
}
export function simulateNeeds(needs, elapsedMinutes, rates = {}) {
  if (!isRecord(needs) || !Number.isFinite(elapsedMinutes) || elapsedMinutes < 0) {
    throw new TypeError("invalid needs interval");
  }
  validateRates(rates);
  const minutes = Math.min(elapsedMinutes, 60 * 24 * 30);
  return Object.freeze({
    hunger: clamp(Math.round(readNeed(needs, "hunger") - (rates.hunger ?? 0.22) * minutes)),
    energy: clamp(Math.round(readNeed(needs, "energy") - (rates.energy ?? 0.12) * minutes)),
    fun: clamp(Math.round(readNeed(needs, "fun") - (rates.fun ?? 0.16) * minutes)),
    cleanliness: clamp(Math.round(readNeed(needs, "cleanliness") - (rates.cleanliness ?? 0.08) * minutes)),
  });
}
export function satisfyNeed(needs, need, amount) {
  if (!isRecord(needs) || !NEED_FIELDS.includes(need) || !Number.isFinite(amount) || amount < 0) {
    throw new TypeError("invalid need action");
  }
  const current = readNeed(needs, need);
  return Object.freeze({ ...needs, [need]: clamp(Math.round(current + Math.min(amount, 100))) });
}
