function validTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0 && Number.isFinite(new Date(value).getTime());
}

export function appendDiary(entries, event, now = Date.now()) {
  if (!Array.isArray(entries) || !event || typeof event !== "object" || Array.isArray(event)
    || typeof event.title !== "string" || typeof event.detail !== "string"
    || !validTimestamp(now)) {
    throw new TypeError("invalid diary event");
  }
  const title = event.title.trim().slice(0, 120);
  const detail = event.detail.trim().slice(0, 1000);
  const id = event.id === undefined ? String(now) : event.id;
  if (!title || !detail || typeof id !== "string" || !id.trim() || id.length > 128) {
    throw new TypeError("empty or invalid diary event");
  }
  const last = entries.at(-1);
  if (last && last.title === title && last.detail === detail
    && validTimestamp(last.createdAt) && now >= last.createdAt && now - last.createdAt < 60000) {
    return [...entries];
  }
  return [...entries, { id, title, detail, createdAt: now }].slice(-200);
}

export function diaryByDay(entries) {
  if (!Array.isArray(entries)) throw new TypeError("diary entries must be an array");
  return entries.reduce((output, entry) => {
    if (!entry || typeof entry !== "object" || !validTimestamp(entry.createdAt)) {
      throw new TypeError("diary contains an invalid timestamp");
    }
    const day = new Date(entry.createdAt).toISOString().slice(0, 10);
    (output[day] ??= []).push(entry);
    return output;
  }, {});
}
