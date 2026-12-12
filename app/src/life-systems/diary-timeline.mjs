function validTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0 && Number.isFinite(new Date(value).getTime());
}

function validateEntries(entries) {
  if (!Array.isArray(entries)) throw new TypeError("diary entries must be an array");
  const ids = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)
      || !validTimestamp(entry.createdAt)) {
      throw new TypeError("diary contains an invalid timestamp or record");
    }
    if (entry.id !== undefined) {
      if (typeof entry.id !== "string" || !entry.id.trim()
        || entry.id.length > 128 || ids.has(entry.id)) {
        throw new TypeError("diary contains an invalid or duplicate identity");
      }
      ids.add(entry.id);
    }
  }
}

export function appendDiary(entries, event, now = Date.now()) {
  validateEntries(entries);
  if (!event || typeof event !== "object" || Array.isArray(event)
    || typeof event.title !== "string" || typeof event.detail !== "string"
    || !validTimestamp(now)) {
    throw new TypeError("invalid diary event");
  }
  const title = event.title.trim().slice(0, 120);
  const detail = event.detail.trim().slice(0, 1000);
  const id = event.id === undefined ? String(now) : event.id;
  if (!title || !detail || typeof id !== "string" || !id.trim() || id.length > 128
    || entries.some((entry) => entry.id === id)) {
    throw new TypeError("empty or duplicate diary event");
  }
  const last = entries.at(-1);
  if (last && last.title === title && last.detail === detail
    && validTimestamp(last.createdAt) && now >= last.createdAt && now - last.createdAt < 60000) {
    return [...entries];
  }
  return [...entries, { id, title, detail, createdAt: now }].slice(-200);
}

export function diaryByDay(entries) {
  validateEntries(entries);
  return entries.reduce((output, entry) => {
    const day = new Date(entry.createdAt).toISOString().slice(0, 10);
    (output[day] ??= []).push(entry);
    return output;
  }, {});
}
