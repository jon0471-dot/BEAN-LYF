const THEMES = new Set(["cozy", "meadow", "moonlit", "sunny", "rainy"]);
const FURNITURE = new Set(["bed", "rug", "window", "plant", "lamp", "shelf"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateFurniture(items) {
  if (!Array.isArray(items) || items.length > FURNITURE.size
    || items.some((item) => typeof item !== "string" || !FURNITURE.has(item))
    || new Set(items).size !== items.length) {
    throw new TypeError("invalid home furniture list");
  }
}

export function scoreHomeEnvironment(home, needs) {
  if (!isRecord(home) || !THEMES.has(home.theme) || !isRecord(needs)) {
    throw new TypeError("invalid home state");
  }
  validateFurniture(home.furniture);
  if (Object.hasOwn(needs, "energy")
    && (!Number.isFinite(needs.energy) || needs.energy < 0 || needs.energy > 100)) {
    throw new TypeError("invalid energy meter");
  }
  const furniture = new Set(home.furniture);
  const comfort = Math.min(100, 40 + (furniture.has("bed") ? 15 : 0)
    + (furniture.has("plant") ? 10 : 0) + (furniture.has("lamp") ? 10 : 0)
    + (furniture.has("rug") ? 10 : 0) + (home.theme === "cozy" ? 15 : 0));
  return Object.freeze({
    comfort,
    restReady: furniture.has("bed") && Number.isFinite(needs.energy) && needs.energy < 30,
    missing: ["bed", "lamp"].filter((item) => !furniture.has(item)),
  });
}

export function placeFurniture(items, item) {
  if (!Array.isArray(items) || items.some((value) => typeof value !== "string" || !FURNITURE.has(value))
    || typeof item !== "string" || !FURNITURE.has(item)) {
    throw new TypeError("invalid furniture");
  }
  return [...new Set([...items, item])].slice(0, FURNITURE.size);
}
