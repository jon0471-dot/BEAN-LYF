const MAX_MEMORY_RETENTION = 200;

function timestampValue(value) {
  if (Number.isSafeInteger(value) && value >= 0 && Number.isFinite(new Date(value).getTime())) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Date.parse(value))) return Date.parse(value);
  return null;
}

function validMemory(memory) {
  return memory !== null && typeof memory === "object" && !Array.isArray(memory)
    && typeof memory.text === "string" && memory.text.trim().length > 0
    && timestampValue(memory.createdAt) !== null;
}

export function rankMemories(memories, query, limit = 5) {
  if (!Array.isArray(memories) || typeof query !== "string"
    || !Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new TypeError("invalid memory search");
  }
  if (memories.some((memory) => !validMemory(memory))) {
    throw new TypeError("memory list contains an invalid record");
  }
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])];
  if (!terms.length) return [];
  return memories.map((memory) => ({
    memory,
    score: terms.reduce((total, term) => total + (memory.text.toLowerCase().includes(term) ? 1 : 0), 0),
    timestamp: timestampValue(memory.createdAt),
  })).filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || right.timestamp - left.timestamp)
    .slice(0, limit)
    .map((entry) => entry.memory);
}

export function pruneMemories(memories, max = 100) {
  if (!Array.isArray(memories) || !Number.isInteger(max) || max < 0 || max > MAX_MEMORY_RETENTION) {
    throw new TypeError("invalid memory retention");
  }
  if (memories.some((memory) => !memory || typeof memory !== "object" || Array.isArray(memory)
    || timestampValue(memory.createdAt) === null)) {
    throw new TypeError("memory list contains an invalid timestamp");
  }
  return [...memories]
    .sort((left, right) => timestampValue(right.createdAt) - timestampValue(left.createdAt))
    .slice(0, max);
}
