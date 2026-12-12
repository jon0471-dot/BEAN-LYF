export function sleepRecovery(energy, durationMinutes, quality = 1) {
  if (!Number.isFinite(energy) || energy < 0 || energy > 100
    || !Number.isFinite(durationMinutes) || durationMinutes < 0
    || !Number.isFinite(quality) || quality < 0 || quality > 1) {
    throw new TypeError("invalid sleep interval");
  }
  const recovered = Math.round(Math.min(100 - energy, Math.min(durationMinutes, 720) * 0.11 * quality));
  const nextEnergy = Math.max(0, Math.min(100, Math.round(energy + recovered)));
  return Object.freeze({
    energy: nextEnergy,
    recovered: nextEnergy - Math.round(energy),
    rested: nextEnergy - Math.round(energy) >= 25,
  });
}
export function sleepWindow(hour, wakeHour, sleepHour) {
  if (![hour, wakeHour, sleepHour].every(Number.isInteger)
    || [hour, wakeHour, sleepHour].some((value) => value < 0 || value > 23)
    || wakeHour === sleepHour) {
    throw new TypeError("invalid sleep window");
  }
  return wakeHour < sleepHour
    ? hour >= sleepHour || hour < wakeHour
    : hour >= sleepHour && hour < wakeHour;
}
