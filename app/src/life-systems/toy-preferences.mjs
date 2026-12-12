const MAX_TOY_PREFERENCES = 100;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readPlays(value) {
  if (value === undefined) return Object.create(null);
  if (!isRecord(value) || Object.keys(value).length > MAX_TOY_PREFERENCES) {
    throw new TypeError("invalid toy preference profile");
  }
  const plays = Object.create(null);
  for (const [id, count] of Object.entries(value)) {
    if (!id.trim() || id !== id.trim() || id.length > 128
      || !Number.isSafeInteger(count) || count < 0) {
      throw new TypeError("invalid toy play count");
    }
    plays[id] = count;
  }
  return plays;
}

export function recordToyPlay(profile, toyId, completed = true) {
  if (!isRecord(profile) || typeof toyId !== "string" || !toyId.trim()
    || toyId !== toyId.trim() || toyId.length > 128 || typeof completed !== "boolean") {
    throw new TypeError("invalid toy play");
  }
  const plays = readPlays(profile.plays);
  if (completed) {
    if (!Object.hasOwn(plays, toyId) && Object.keys(plays).length >= MAX_TOY_PREFERENCES) {
      throw new Error("toy preference history is full");
    }
    const next = (plays[toyId] ?? 0) + 1;
    if (!Number.isSafeInteger(next)) throw new RangeError("toy play count would overflow");
    plays[toyId] = next;
  } else if (!Object.hasOwn(plays, toyId)) {
    plays[toyId] = 0;
  }
  const entries = Object.entries(plays);
  const favorite = entries.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0] ?? null;
  const total = Object.values(plays).reduce((sum, count) => sum + count, 0);
  if (!Number.isSafeInteger(total)) throw new RangeError("total toy plays would overflow");
  return Object.freeze({ plays, favorite, lastPlayed: toyId, total });
}

export function toyRecommendation(profile, available) {
  if (!Array.isArray(available) || available.length > MAX_TOY_PREFERENCES
    || available.some((id) => typeof id !== "string" || !id.trim() || id !== id.trim() || id.length > 128)) {
    throw new TypeError("available toys required");
  }
  const plays = readPlays(profile?.plays);
  return [...new Set(available)].map((id) => ({ id, plays: Object.hasOwn(plays, id) ? plays[id] : 0 }))
    .sort((left, right) => left.plays - right.plays || left.id.localeCompare(right.id))[0]?.id ?? null;
}
