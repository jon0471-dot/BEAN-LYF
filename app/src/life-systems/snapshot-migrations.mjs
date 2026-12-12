export const CURRENT_LIFE_SCHEMA = 2;
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validateWellness(value) {
  if (!isRecord(value)) throw new TypeError("wellness snapshot must be an object");
  const checkIn = value.lastCheckInAt;
  if (checkIn !== undefined && checkIn !== null
    && (typeof checkIn !== "string" || !Number.isFinite(Date.parse(checkIn)))) {
    throw new TypeError("wellness lastCheckInAt must be a valid timestamp or null");
  }
}
export function migrateLifeSnapshot(input) {
  if (!isRecord(input)) throw new TypeError("snapshot object required");
  const version = Object.hasOwn(input, "schemaVersion") ? input.schemaVersion : 1;
  if (!Number.isSafeInteger(version) || version < 1 || version > CURRENT_LIFE_SCHEMA) {
    throw new Error("unsupported snapshot schema");
  }
  let state = { ...input };
  if (version === 1) {
    if (state.wellness !== undefined) validateWellness(state.wellness);
    if (state.quests !== undefined && !Array.isArray(state.quests)) {
      throw new TypeError("legacy quests must be an array when present");
    }
    const legacyWellness = isRecord(state.wellness) ? state.wellness : {};
    state = {
      ...state, schemaVersion: 2,
      wellness: { ...legacyWellness, lastCheckInAt: legacyWellness.lastCheckInAt ?? state.updatedAt ?? null },
      quests: state.quests ?? [],
    };
  }
  if (state.wellness !== undefined) validateWellness(state.wellness);
  return Object.freeze(state);
}
export function validateLifeSnapshot(state) {
  if (!isRecord(state) || state.schemaVersion !== CURRENT_LIFE_SCHEMA
    || (state.quests !== undefined && !Array.isArray(state.quests))) return false;
  if (state.wellness !== undefined) {
    try { validateWellness(state.wellness); } catch { return false; }
  }
  return true;
}
