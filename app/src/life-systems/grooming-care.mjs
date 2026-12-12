const GAINS = Object.freeze({ brush: 22, bath: 40, tidy: 12 });

function validMeter(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

export function groomCompanion(state, action) {
  if (!state || typeof state !== "object" || Array.isArray(state)
    || !Object.hasOwn(state, "cleanliness")
    || !Object.hasOwn(GAINS, action) || !validMeter(state.cleanliness)
    || (Object.hasOwn(state, "energy") && !validMeter(state.energy))) {
    throw new TypeError("invalid grooming action");
  }
  const cost = action === "bath" ? 12 : action === "brush" ? 4 : 2;
  const energy = Object.hasOwn(state, "energy") ? state.energy : 100;
  return Object.freeze({
    ...state,
    cleanliness: Math.min(100, state.cleanliness + GAINS[action]),
    energy: Math.max(0, energy - cost),
    lastGrooming: action,
  });
}

export function groomingReminder(cleanliness) {
  if (!validMeter(cleanliness)) throw new TypeError("cleanliness must be between 0 and 100");
  return cleanliness < 25 ? "groom-now" : cleanliness < 55 ? "groom-soon" : "fresh";
}
