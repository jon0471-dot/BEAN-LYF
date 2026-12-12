const MAX_ENRICHMENT_HISTORY = 200;

function validActivityId(value) {
  return typeof value === "string" && value.length > 0 && value === value.trim() && value.length <= 128;
}

export function chooseEnrichment(history, available, needs, seed = 0) {
  if (!Array.isArray(history) || !Array.isArray(available) || !Number.isSafeInteger(seed)
    || history.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry)
      || !validActivityId(entry.activity))) {
    throw new TypeError("invalid enrichment input");
  }
  const candidates = available.filter((item) =>
    item && typeof item === "object" && !Array.isArray(item) && validActivityId(item.id),
  );
  if (!candidates.length) throw new TypeError("no valid enrichment activities are available");
  const ids = new Set();
  for (const item of candidates) {
    if (ids.has(item.id)) throw new TypeError("duplicate enrichment activity identity");
    ids.add(item.id);
  }
  const recent = new Set(history.slice(-3).map((item) => item.activity));
  const unseen = candidates.filter((item) => !recent.has(item.id));
  const pool = unseen.length ? unseen : candidates;
  const index = Math.abs(seed) % pool.length;
  return Object.freeze({
    activity: pool[index],
    reason: Number.isFinite(needs?.fun) && needs.fun < 35 ? "restore-fun" : "variety",
  });
}

export function recordEnrichment(history, id, max = 50) {
  if (!Array.isArray(history) || history.length > MAX_ENRICHMENT_HISTORY
    || !validActivityId(id) || !Number.isSafeInteger(max) || max < 1 || max > MAX_ENRICHMENT_HISTORY) {
    throw new TypeError("invalid enrichment history");
  }
  if (history.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry)
    || !validActivityId(entry.activity))) {
    throw new TypeError("invalid enrichment history entry");
  }
  return [...history, { activity: id, at: Date.now() }].slice(-max);
}
