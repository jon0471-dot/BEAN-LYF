const clamp = (value) => Math.max(0, Math.min(100, value));
const NEED_FIELDS = ["hunger", "energy", "fun", "cleanliness"];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateRates(rates) {
  if (!isRecord(rates) || Object.keys(rates).some((field) => !NEED_FIELDS.includes(field))) {
    throw new TypeError("invalid need decay rates");
  }
  for (const field of NEED_FIELDS) {
    if (Object.hasOwn(rates, field)
      && (!Number.isFinite(rates[field]) || rates[field] < 0)) {
      throw new TypeError(`invalid ${field} decay rate`);
    }
  }
}

export function simulateNeeds(needs, elapsedMinutes, rates = {}) {
  if (!isRecord(needs) || !Number.isFinite(elapsedMinutes) || elapsedMinutes < 0) {
    throw new TypeError("invalid needs interval");
  }
  validateRates(rates);
  const bounded = (value) => Number.isFinite(value) ? clamp(value) : 50;
  const minutes = Math.min(elapsedMinutes, 60 * 24 * 30);
  return Object.freeze({
    hunger: clamp(bounded(needs.hunger) - (rates.hunger ?? 0.22) * minutes),
    energy: clamp(bounded(needs.energy) - (rates.energy ?? 0.12) * minutes),
    fun: clamp(bounded(needs.fun) - (rates.fun ?? 0.16) * minutes),
    cleanliness: clamp(bounded(needs.cleanliness) - (rates.cleanliness ?? 0.08) * minutes),
  });
}

export function satisfyNeed(needs, need, amount) {
  if (!isRecord(needs) || !NEED_FIELDS.includes(need)
    || !Number.isFinite(amount) || amount < 0) {
    throw new TypeError("invalid need action");
  }
  const current = Number.isFinite(needs[need]) ? needs[need] : 0;
  return Object.freeze({ ...needs, [need]: clamp(current + Math.min(amount, 100)) });
}
