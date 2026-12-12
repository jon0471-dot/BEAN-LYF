function validEvent(event) {
  return event !== null && typeof event === "object" && !Array.isArray(event)
    && typeof event.id === "string" && event.id.trim().length > 0 && event.id.length <= 128
    && typeof event.title === "string" && event.title.trim().length > 0
    && Number.isFinite(Date.parse(event.startsAt));
}

function validateEvents(events) {
  if (!Array.isArray(events) || events.some((event) => !validEvent(event))) {
    throw new TypeError("calendar contains an invalid event");
  }
}

export function addLocalEvent(events, event) {
  validateEvents(events);
  if (!validEvent(event)) throw new TypeError("invalid local event");
  if (events.some((entry) => entry.id === event.id)) return [...events];
  return [...events, {
    id: event.id,
    title: event.title.trim().slice(0, 120),
    startsAt: new Date(event.startsAt).toISOString(),
    kind: String(event.kind ?? "moment").trim().slice(0, 40) || "moment",
  }].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt)).slice(0, 200);
}

export function upcomingEvents(events, now = Date.now(), limit = 10) {
  validateEvents(events);
  if (!Number.isFinite(now) || !Number.isInteger(limit) || limit < 0 || limit > 50) {
    throw new TypeError("invalid event query");
  }
  return events.filter((event) => Date.parse(event.startsAt) >= now)
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt))
    .slice(0, limit);
}
