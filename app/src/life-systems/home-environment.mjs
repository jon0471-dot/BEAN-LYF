const THEMES = new Set(["cozy", "meadow", "moonlit", "sunny", "rainy"]);
const FURNITURE = new Set(["bed", "rug", "window", "plant", "lamp", "shelf"]);

export function scoreHomeEnvironment(home, needs) {
  if (!home || typeof home !== "object" || Array.isArray(home)
    || !THEMES.has(home.theme) || !Array.isArray(home.furniture)
    || home.furniture.some((item) => typeof item !== "string" || !FURNITURE.has(item))
    || !needs || typeof needs !== "object" || Array.isArray(needs)
    || (needs.energy !== undefined && (!Number.isFinite(needs.energy) || needs.energy < 0 || needs.energy > 100))) {
    throw new TypeError("invalid home state");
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
