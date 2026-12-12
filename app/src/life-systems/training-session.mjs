export function startTraining(state, skill, minutes = 5) {
  if (!state || typeof state !== "object" || Array.isArray(state)
    || typeof skill !== "string" || !skill.trim()
    || !Number.isInteger(minutes) || minutes < 1 || minutes > 30
    || !Number.isFinite(state.energy) || state.energy < 10 || state.energy > 100) {
    throw new TypeError("training cannot start");
  }
  return Object.freeze({
    skill: skill.trim().slice(0, 60),
    minutes,
    energyAfter: Math.max(0, state.energy - minutes * 0.7),
    startedAt: Date.now(),
    status: "active",
  });
}

export function finishTraining(session, success) {
  if (!session || typeof session !== "object" || Array.isArray(session)
    || session.status !== "active" || typeof success !== "boolean"
    || !Number.isInteger(session.minutes) || session.minutes < 1 || session.minutes > 30
    || (Object.hasOwn(session, "skill")
      && (typeof session.skill !== "string" || !session.skill.trim() || session.skill.length > 60))
    || (Object.hasOwn(session, "startedAt")
      && (!Number.isSafeInteger(session.startedAt) || session.startedAt < 0))) {
    throw new TypeError("invalid training completion");
  }
  const xp = success ? session.minutes * 2 : session.minutes;
  if (!Number.isSafeInteger(xp)) throw new RangeError("training XP would overflow");
  return Object.freeze({ ...session, status: "completed", success, xp });
}
