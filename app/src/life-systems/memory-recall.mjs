function validMemory(memory) {
  return memory !== null && typeof memory === "object" && !Array.isArray(memory)
    && typeof memory.text === "string" && Number.isSafeInteger(memory.createdAt)
    && memory.createdAt >= 0 && Number.isFinite(new Date(memory.createdAt).getTime());
}

function validMemoryTimestamp(memory) {
  return memory !== null && typeof memory === "object" && !Array.isArray(memory)
    && Number.isSafeInteger(memory.createdAt) && memory.createdAt >= 0
    && Number.isFinite(new Date(memory.createdAt).getTime());
}

export function rankMemories(memories, query, limit = 5) {
  if (!Array.isArray(memories) || typeof query !== "string"
    || !Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new TypeError("invalid memory search");
  }
  if (memories.some((memory) => !validMemory(memory))) {
    throw new TypeError("memory list contains an invalid record");
  }
  const terms = [...new Set(query.toLowerCase().match(/[\\p{L}\\p{N}]{2,}/gu) ?? [])];
  if (!terms.length) return [];
  return memories.map((memory) => ({
    memory,
    score: terms.reduce((total, term) => total + (memory.text.toLowerCase().includes(term) ? 1 : 0), 0),
  })).filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || right.memory.createdAt - left.memory.createdAt)
    .slice(0, limit)
    .map((entry) => entry.memory);
}

export function pruneMemories(memories, max = 100) {
  if (!Array.isArray(memories) || !Number.isInteger(max) || max < 0) {
    throw new TypeError("invalid memory retention");
  }
  if (memories.some((memory) => !validMemoryTimestamp(memory))) {
    throw new TypeError("memory list contains an invalid timestamp");
  }
  return [...memories].sort((left, right) => right.createdAt - left.createdAt).slice(0, max);
}
