const MAX_ENRICHMENT_HISTORY = 200;

export function chooseEnrichment(history, available, needs, seed = 0) {
  if (!Array.isArray(history) || !Array.isArray(available) || !Number.isSafeInteger(seed)) {
    throw new TypeError("invalid enrichment input");
  }
  const candidates = available.filter((item) =>
    item && typeof item === "object" && !Array.isArray(item)
    && typeof item.id === "string" && item.id.trim().length > 0 && item.id.length <= 128,
  );
  if (!candidates.length) {
    throw new TypeError("no valid enrichment activities are available");
  }
  const recent = new Set(history.slice(-3).map((item) => item?.activity));
  const unseen = candidates.filter((item) => !recent.has(item.id));
  const pool = unseen.length ? unseen : candidates;
  const index = Math.abs(seed) % pool.length;
  return Object.freeze({
    activity: pool[index],
    reason: Number.isFinite(needs?.fun) && needs.fun < 35 ? "restore-fun" : "variety",
  });
}

export function recordEnrichment(history, id, max = 50) {
  if (!Array.isArray(history) || typeof id !== "string" || !id.trim() || id.length > 128
    || !Number.isSafeInteger(max) || max < 1 || max > MAX_ENRICHMENT_HISTORY) {
    throw new TypeError("invalid enrichment history");
  }
  return [...history, { activity: id, at: Date.now() }].slice(-max);
}
