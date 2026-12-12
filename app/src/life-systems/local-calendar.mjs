function validStartsAt(value) {
  if (typeof value !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(value);
  if (!match) return false;
  const day = new Date(`${match[1]}T00:00:00.000Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== match[1]) return false;
  if (value.includes("T") && !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}
function validEvent(event) {
  return event !== null && typeof event === "object" && !Array.isArray(event)
    && typeof event.id === "string" && event.id.trim().length > 0
    && event.id === event.id.trim() && event.id.length <= 128
    && typeof event.title === "string" && event.title.trim().length > 0
    && validStartsAt(event.startsAt)
    && (event.kind === undefined || event.kind === null || typeof event.kind === "string");
}
function validateEvents(events) {
  if (!Array.isArray(events) || events.some((event) => !validEvent(event))) throw new TypeError("calendar contains an invalid event");
  const ids = new Set();
  for (const event of events) {
    if (ids.has(event.id)) throw new TypeError("calendar contains duplicate event identities");
    ids.add(event.id);
  }
}
export function addLocalEvent(events, event) {
  validateEvents(events);
  if (!validEvent(event)) throw new TypeError("invalid local event");
  if (events.some((entry) => entry.id === event.id)) return [...events];
  return [...events, {
    id: event.id, title: event.title.trim().slice(0, 120),
    startsAt: new Date(event.startsAt).toISOString(),
    kind: String(event.kind ?? "moment").trim().slice(0, 40) || "moment",
  }].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt)).slice(0, 200);
}
export function upcomingEvents(events, now = Date.now(), limit = 10) {
  validateEvents(events);
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isInteger(limit) || limit < 0 || limit > 50) {
    throw new TypeError("invalid event query");
  }
  return events.filter((event) => Date.parse(event.startsAt) >= now)
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt)).slice(0, limit);
}
