export interface PetNeeds {
  hunger: number;
  energy: number;
  fun: number;
  cleanliness: number;
}
export interface PetRoutine {
  wakeHour: number;
  sleepHour: number;
  playMinutes: number;
}
export interface PetMemory { id: string; text: string; createdAt: string; }
export interface PetDiaryEntry { id: string; title: string; detail: string; createdAt: string; }
export interface PetFriend { companionId: string; name: string; affinity: number; }
export interface PetLifeSnapshot {
  needs: PetNeeds;
  mood: string;
  bond: number;
  level: number;
  experience: number;
  totalInteractions: number;
  routine: PetRoutine;
  routinePhase: string;
  currentActivity: string;
  homeTheme: string;
  unlockedItems: string[];
  equippedItems: string[];
  friends: PetFriend[];
  memories: PetMemory[];
  diary: PetDiaryEntry[];
  toyPlayCount: number;
  favoriteToy: string | null;
  lastToyPlayed: string | null;
  roomFurniture: string[];
}

export interface PetLifeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PetLifeStorageUpdate {
  companionId: string;
  snapshot: PetLifeSnapshot;
}

export interface PetLifeStorageWrite {
  key: string;
  value: string;
}

const MAX_U32 = 0xffff_ffff;
const VALID_THEMES = new Set(["cozy", "meadow", "moonlit", "sunny", "rainy"]);
const VALID_TOYS = new Set(["ball", "feather", "puzzle", "plush", "bubbles"]);
const VALID_FURNITURE = new Set(["bed", "rug", "window", "plant", "lamp", "shelf"]);
const STARTER_ITEMS = ["cap", "glasses", "scarf", "bow"];

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function boundedInteger(value: unknown, minimum: number, maximum: number, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value)
    ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

function boundedText(value: unknown, fallback: string, maxLength: number): string {
  return typeof value === "string" && value.trim().length
    ? value.trim().slice(0, maxLength) : fallback;
}

function uniqueStrings(value: unknown, fallback: string[], maximum: number): string[] {
  if (!Array.isArray(value)) return [...fallback];
  return [...new Set(value.filter((item): item is string =>
    typeof item === "string" && item.trim().length > 0 && item.trim().length <= 80
  ).map((item) => item.trim()))].slice(0, maximum);
}

function normalizeMemories(value: unknown): PetMemory[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 40).flatMap((entry, index) => {
    const item = asRecord(entry);
    if (!Object.keys(item).length) return [];
    return [{
      id: boundedText(item.id, `legacy-memory-${index}`, 128),
      text: boundedText(item.text, "A remembered moment", 2000),
      createdAt: boundedText(item.createdAt, "unknown", 80),
    }];
  });
}

function normalizeDiary(value: unknown): PetDiaryEntry[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 90).flatMap((entry, index) => {
    const item = asRecord(entry);
    if (!Object.keys(item).length) return [];
    return [{
      id: boundedText(item.id, `legacy-diary-${index}`, 128),
      title: boundedText(item.title, "A little moment", 160),
      detail: boundedText(item.detail, "A saved companion moment", 2000),
      createdAt: boundedText(item.createdAt, "unknown", 80),
    }];
  });
}

export function normalizePetLifeSnapshot(value: unknown, ownerId = ""): PetLifeSnapshot {
  const defaults = defaultPetLife();
  const raw = asRecord(value);
  const needs = asRecord(raw.needs);
  const savedRoutine = asRecord(raw.routine);
  const wakeHour = savedRoutine.wakeHour;
  const sleepHour = savedRoutine.sleepHour;
  const playMinutes = savedRoutine.playMinutes;
  const routineIsValid =
    typeof wakeHour === "number" && Number.isInteger(wakeHour) && wakeHour >= 0 && wakeHour <= 23 &&
    typeof sleepHour === "number" && Number.isInteger(sleepHour) && sleepHour >= 0 && sleepHour <= 23 &&
    wakeHour !== sleepHour &&
    typeof playMinutes === "number" && Number.isInteger(playMinutes) && playMinutes >= 5 && playMinutes <= 90;
  const routine: PetRoutine = routineIsValid
    ? { wakeHour: wakeHour as number, sleepHour: sleepHour as number, playMinutes: playMinutes as number }
    : defaults.routine;

  let level = boundedInteger(raw.level, 1, 50, defaults.level);
  let experience = boundedInteger(raw.experience, 0, MAX_U32, defaults.experience);
  while (level < 50 && experience >= level * 100) {
    experience -= level * 100;
    level += 1;
  }
  if (level >= 50) experience = 0;

  const unlockedItems = uniqueStrings(raw.unlockedItems, defaults.unlockedItems, 64);
  for (const item of STARTER_ITEMS) if (!unlockedItems.includes(item)) unlockedItems.push(item);
  if (level >= 3 && !unlockedItems.includes("crown")) unlockedItems.push("crown");
  if (level >= 5 && !unlockedItems.includes("backpack")) unlockedItems.push("backpack");
  const equippedItems = uniqueStrings(raw.equippedItems, [], 64)
    .filter((item) => unlockedItems.includes(item));

  const friendIds = new Set<string>();
  const friends: PetFriend[] = Array.isArray(raw.friends)
    ? raw.friends.slice(0, 100).flatMap((entry) => {
      const item = asRecord(entry);
      const companionId = boundedText(item.companionId, "", 128);
      if (!companionId || companionId === ownerId || friendIds.has(companionId)) return [];
      friendIds.add(companionId);
      return [{
        companionId,
        name: boundedText(item.name, "Companion", 80),
        affinity: boundedInteger(item.affinity, 0, 100, 0),
      }];
    })
    : [];

  const furniture = uniqueStrings(raw.roomFurniture, defaults.roomFurniture, VALID_FURNITURE.size)
    .filter((item) => VALID_FURNITURE.has(item));
  const favoriteToy = typeof raw.favoriteToy === "string" && VALID_TOYS.has(raw.favoriteToy)
    ? raw.favoriteToy : null;
  const lastToyPlayed = typeof raw.lastToyPlayed === "string" && VALID_TOYS.has(raw.lastToyPlayed)
    ? raw.lastToyPlayed : null;
  const currentHour = new Date().getHours();
  const awake = routine.wakeHour < routine.sleepHour
    ? currentHour >= routine.wakeHour && currentHour < routine.sleepHour
    : currentHour >= routine.wakeHour || currentHour < routine.sleepHour;
  const routinePhase = !awake ? "quiet time"
    : (currentHour + 24 - routine.wakeHour) % 24 < 2 ? "morning hello" : "little adventures";
  const normalizedNeeds: PetNeeds = {
    hunger: boundedInteger(needs.hunger, 0, 100, defaults.needs.hunger),
    energy: boundedInteger(needs.energy, 0, 100, defaults.needs.energy),
    fun: boundedInteger(needs.fun, 0, 100, defaults.needs.fun),
    cleanliness: boundedInteger(needs.cleanliness, 0, 100, defaults.needs.cleanliness),
  };
  const mood = normalizedNeeds.energy < 22 ? "sleepy"
    : normalizedNeeds.hunger < 22 ? "hungry"
    : normalizedNeeds.fun < 22 ? "bored"
    : normalizedNeeds.cleanliness < 22 ? "messy"
    : normalizedNeeds.hunger > 75 && normalizedNeeds.energy > 75 && normalizedNeeds.fun > 75
      ? "happy" : "content";

  return {
    needs: normalizedNeeds,
    mood,
    bond: boundedInteger(raw.bond, 0, 100, defaults.bond),
    level,
    experience,
    totalInteractions: boundedInteger(raw.totalInteractions, 0, MAX_U32, defaults.totalInteractions),
    routine,
    routinePhase,
    currentActivity: boundedText(raw.currentActivity, defaults.currentActivity, 120),
    homeTheme: typeof raw.homeTheme === "string" && VALID_THEMES.has(raw.homeTheme)
      ? raw.homeTheme : defaults.homeTheme,
    unlockedItems,
    equippedItems,
    friends,
    memories: normalizeMemories(raw.memories),
    diary: normalizeDiary(raw.diary),
    toyPlayCount: boundedInteger(raw.toyPlayCount, 0, MAX_U32, defaults.toyPlayCount),
    favoriteToy,
    lastToyPlayed,
    roomFurniture: furniture,
  };
}

export function applyLocalFriendVisit(
  current: PetLifeSnapshot,
  owner: { id: string; name: string },
): PetLifeSnapshot {
  if (!owner || typeof owner.id !== "string" || owner.id !== owner.id.trim()
    || !owner.id || owner.id.length > 128
    || typeof owner.name !== "string" || !owner.name.trim() || owner.name.length > 80) {
    throw new Error("A valid companion identity is required");
  }
  const ownerName = owner.name.trim();
  const state = normalizePetLifeSnapshot(current);
  const existing = state.friends.find((entry) => entry.companionId === owner.id);
  if (existing) existing.affinity = clamp(existing.affinity + 5);
  else {
    if (state.friends.length >= 100) throw new Error("Your companion's friend list is full");
    state.friends.push({ companionId: owner.id, name: ownerName, affinity: 5 });
  }
  state.needs.fun = clamp(state.needs.fun + 10);
  state.currentActivity = "visiting a friend";
  record(state, "A friend visited", "A companion friend stopped by for a visit.", `Spent time with ${ownerName}`);
  refreshMood(state);
  return state;
}

function assertPetLifeSnapshotShape(value: unknown): asserts value is Record<string, unknown> {
  const fail = (detail: string): never => {
    throw new Error(`Saved Pet Life snapshot is structurally invalid (${detail}); the original snapshot was preserved`);
  };
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail("expected an object root");
  }
  const raw = value as Record<string, unknown>;
  const objectFields = ["needs", "routine"];
  for (const field of objectFields) {
    if (field in raw && (raw[field] === null || typeof raw[field] !== "object" || Array.isArray(raw[field]))) {
      fail(`expected '${field}' to be an object`);
    }
  }

  const numericFields = [
    "level", "experience", "bond", "totalInteractions", "toyPlayCount",
  ];
  for (const field of numericFields) {
    if (field in raw && (typeof raw[field] !== "number" || !Number.isFinite(raw[field]))) {
      fail(`expected '${field}' to be numeric`);
    }
  }
  const needs = raw.needs as Record<string, unknown> | undefined;
  for (const field of ["hunger", "energy", "fun", "cleanliness"]) {
    if (needs && field in needs && (typeof needs[field] !== "number" || !Number.isFinite(needs[field]))) {
      fail(`expected needs.${field} to be numeric`);
    }
  }
  const routine = raw.routine as Record<string, unknown> | undefined;
  for (const field of ["wakeHour", "sleepHour", "playMinutes"]) {
    if (routine && field in routine && (typeof routine[field] !== "number" || !Number.isFinite(routine[field]))) {
      fail(`expected routine.${field} to be numeric`);
    }
  }

  const stringFields = ["mood", "routinePhase", "currentActivity", "homeTheme"];
  for (const field of stringFields) {
    if (field in raw && typeof raw[field] !== "string") {
      fail(`expected '${field}' to be a string`);
    }
  }
  for (const field of ["favoriteToy", "lastToyPlayed"]) {
    if (field in raw && raw[field] !== null && typeof raw[field] !== "string") {
      fail(`expected '${field}' to be a string or null`);
    }
  }

  const stringArrays = ["unlockedItems", "equippedItems", "roomFurniture"];
  for (const field of stringArrays) {
    if (!(field in raw)) continue;
    if (!Array.isArray(raw[field]) || raw[field].some((item) => typeof item !== "string" || item.length === 0)) {
      fail(`expected '${field}' to contain only non-empty strings`);
    }
  }
  if ("friends" in raw) {
    if (!Array.isArray(raw.friends) || raw.friends.some((entry) => {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return true;
      const friend = entry as Record<string, unknown>;
      return typeof friend.companionId !== "string"
        || typeof friend.name !== "string"
        || typeof friend.affinity !== "number"
        || !Number.isFinite(friend.affinity);
    })) {
      fail("expected friends to contain valid friendship objects");
    }
  }
  if ("memories" in raw) {
    if (!Array.isArray(raw.memories) || raw.memories.some((entry) => {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return true;
      const memory = entry as Record<string, unknown>;
      return typeof memory.id !== "string" || typeof memory.text !== "string";
    })) {
      fail("expected memories to contain valid memory objects");
    }
  }
  if ("diary" in raw) {
    if (!Array.isArray(raw.diary) || raw.diary.some((entry) => {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return true;
      const diary = entry as Record<string, unknown>;
      return typeof diary.id !== "string"
        || typeof diary.title !== "string"
        || typeof diary.detail !== "string";
    })) {
      fail("expected diary to contain valid diary objects");
    }
  }
}

export function readBrowserPetLifeSnapshot(
  storage: PetLifeStorage,
  companionId: string,
): PetLifeSnapshot {
  const saved = storage.getItem("bean-lyf-life:" + companionId);
  if (saved === null) return defaultPetLife();

  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch {
    throw new Error("Saved Pet Life snapshot is not valid JSON; the original snapshot was preserved");
  }
  assertPetLifeSnapshotShape(parsed);
  return normalizePetLifeSnapshot(parsed, companionId);
}

export function readBrowserJsonArray<T>(
  storage: PetLifeStorage,
  key: string,
  isValidItem: (value: unknown) => value is T,
): T[] {
  if (!key || key.trim().length === 0 || key.length > 512) {
    throw new Error("Browser storage read contains an invalid key");
  }
  const encoded = storage.getItem(key);
  if (encoded === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    throw new Error("Saved browser data is not valid JSON; the original record was preserved");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Saved browser data must be an array; the original record was preserved");
  }

  const items: T[] = [];
  for (let index = 0; index < parsed.length; index += 1) {
    const item: unknown = parsed[index];
    if (!isValidItem(item)) {
      throw new Error(
        `Saved browser data item ${index + 1} is invalid; the original record was preserved`,
      );
    }
    items.push(item);
  }
  return items;
}

function saveBrowserStorageBatch(
  storage: PetLifeStorage,
  updates: PetLifeStorageWrite[],
): void {
  if (!updates.length) return;

  const keys = new Set<string>();
  const prepared = updates.map(({ key, value }) => {
    if (typeof key !== "string" || key.trim().length === 0 || key.length > 512) {
      throw new Error("Browser storage write contains an invalid key");
    }
    if (typeof value !== "string") {
      throw new Error("Browser storage write contains a non-string value");
    }
    if (keys.has(key)) throw new Error("Browser storage write contains a duplicate key");
    keys.add(key);
    return { key, value };
  });

  // Read every prior value before the first write so the entire batch can roll back.
  const previous = prepared.map(({ key }) => ({ key, value: storage.getItem(key) }));
  const attempted: string[] = [];
  try {
    for (const item of prepared) {
      attempted.push(item.key);
      storage.setItem(item.key, item.value);
    }
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const key of attempted.reverse()) {
      const prior = previous.find((item) => item.key === key)?.value ?? null;
      try {
        if (prior === null) storage.removeItem(key);
        else storage.setItem(key, prior);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length) {
      throw new Error(
        `Browser storage save failed and rollback was incomplete: ${String(error)}; ${rollbackErrors.map(String).join("; ")}`,
      );
    }
    throw error;
  }
}

export function saveBrowserPetLifeSnapshots(
  storage: PetLifeStorage,
  updates: PetLifeStorageUpdate[],
  additionalWrites: PetLifeStorageWrite[] = [],
): void {
  const ids = new Set<string>();
  const petWrites = updates.map(({ companionId, snapshot }) => {
    if (!companionId || ids.has(companionId)) {
      throw new Error("Pet Life save contains an invalid or duplicate companion ID");
    }
    ids.add(companionId);
    return {
      key: "bean-lyf-life:" + companionId,
      value: JSON.stringify(snapshot),
    };
  });
  saveBrowserStorageBatch(storage, [...petWrites, ...additionalWrites]);
}

export function defaultPetLife(): PetLifeSnapshot {
  return {
    needs: { hunger: 86, energy: 88, fun: 82, cleanliness: 96 },
    mood: "content", bond: 0, level: 1, experience: 0, totalInteractions: 0,
    routine: { wakeHour: 8, sleepHour: 22, playMinutes: 20 },
    routinePhase: "morning hello",
    currentActivity: "wandering", homeTheme: "cozy",
    unlockedItems: ["cap", "glasses", "scarf", "bow"], equippedItems: [],
    friends: [], memories: [], diary: [],
    toyPlayCount: 0, favoriteToy: null, lastToyPlayed: null,
    roomFurniture: ["bed", "rug", "window", "plant"],
  };
}

function clamp(value: number): number { return Math.max(0, Math.min(100, value)); }
function awardXp(state: PetLifeSnapshot, points: number): void {
  // Keep the preview and native runtime consistent, including legacy over-cap saves.
  if (state.level >= 50) {
    state.level = 50;
    state.experience = 0;
  } else {
    state.experience += points;
    while (state.experience >= state.level * 100 && state.level < 50) {
      state.experience -= state.level * 100;
      state.level += 1;
    }
    if (state.level >= 50) state.experience = 0;
  }
  if (state.level >= 3 && !state.unlockedItems.includes("crown")) state.unlockedItems.push("crown");
  if (state.level >= 5 && !state.unlockedItems.includes("backpack")) state.unlockedItems.push("backpack");
}
function record(state: PetLifeSnapshot, title: string, detail: string, memory: string): void {
  const createdAt = new Date().toISOString();
  state.memories.unshift({ id: crypto.randomUUID(), text: memory, createdAt });
  state.memories = state.memories.slice(0, 40);
  state.diary.unshift({ id: crypto.randomUUID(), title, detail, createdAt });
  state.diary = state.diary.slice(0, 90);
}
function refreshMood(state: PetLifeSnapshot): void {
  const n = state.needs;
  state.mood = n.energy < 22 ? "sleepy" : n.hunger < 22 ? "hungry" :
    n.fun < 22 ? "bored" : n.cleanliness < 22 ? "messy" :
    n.hunger > 75 && n.energy > 75 && n.fun > 75 ? "happy" : "content";
}

export function applyLocalPetAction(
  current: PetLifeSnapshot, action: string, item?: string, friend?: { id: string; name: string },
): PetLifeSnapshot {
  const state = normalizePetLifeSnapshot(current);
  state.totalInteractions = Math.min(MAX_U32, state.totalInteractions + 1);
  let title = "A little moment", detail = "You spent time together.", memory = "Spent a little time with you";
  switch (action) {
    case "pet": case "greet":
      state.needs.fun = clamp(state.needs.fun + 7); state.bond = clamp(state.bond + 3);
      awardXp(state, 3); state.currentActivity = "sharing affection";
      title = "A little affection"; detail = "You spent a warm moment together."; memory = "A kind moment with you"; break;
    case "feed":
      state.needs.hunger = clamp(state.needs.hunger + 32); awardXp(state, 4);
      state.currentActivity = "enjoying a snack"; title = "Snack time"; detail = "A favourite snack made the day brighter."; memory = "Shared a tasty snack"; break;
    case "play": case "toy":
      state.needs.fun = clamp(state.needs.fun + 26); state.needs.energy = clamp(state.needs.energy - 10);
      state.needs.hunger = clamp(state.needs.hunger - 5); state.bond = clamp(state.bond + 2);
      awardXp(state, 10); state.currentActivity = "playing";
      title = "Playtime"; detail = "You played together and made a new little memory."; memory = "Had a fun play session"; break;
    case "nap":
      state.needs.energy = clamp(state.needs.energy + 34); state.currentActivity = "taking a nap";
      title = "A peaceful nap"; detail = "Your companion had time to recharge."; memory = "Enjoyed a peaceful nap"; break;
    case "play_toy": {
      const effects: Record<string, { fun: number; energy: number; bond: number }> = {
        ball: { fun: 23, energy: 12, bond: 2 },
        feather: { fun: 18, energy: 9, bond: 2 },
        puzzle: { fun: 16, energy: 4, bond: 3 },
        plush: { fun: 14, energy: 0, bond: 4 },
        bubbles: { fun: 25, energy: 10, bond: 2 },
      };
      if (!item || !effects[item]) throw new Error("Choose a toy from the Pet Home toy box");
      const effect = effects[item];
      state.needs.fun = clamp(state.needs.fun + effect.fun);
      state.needs.energy = clamp(state.needs.energy - effect.energy);
      state.needs.hunger = clamp(state.needs.hunger - 3);
      state.bond = clamp(state.bond + effect.bond);
      state.toyPlayCount = Math.min(MAX_U32, state.toyPlayCount + 1);
      state.favoriteToy = item;
      state.lastToyPlayed = item;
      awardXp(state, 8);
      state.currentActivity = `playing with the ${item}`;
      title = "Toy time"; detail = `You played with the ${item} together.`; memory = `Played with the ${item}`; break;
    }
    case "decorate": {
      const furniture = ["bed", "rug", "window", "plant", "lamp", "shelf"];
      if (!item || !furniture.includes(item)) throw new Error("Choose an available room item");
      state.roomFurniture = state.roomFurniture.includes(item)
        ? state.roomFurniture.filter((placed) => placed !== item)
        : [...state.roomFurniture, item];
      state.currentActivity = "making the room feel like home";
      title = "A little room refresh";
      detail = `You updated the ${item} in your companion's room.`;
      memory = `Changed the room: ${item}`;
      break;
    }
    case "wake":
      state.needs.energy = clamp(state.needs.energy + 12); state.currentActivity = "waking up";
      title = "Good morning"; detail = "Your companion is ready to spend time with you."; memory = "Woke up for a new day"; break;
    case "clean":
      state.needs.cleanliness = clamp(state.needs.cleanliness + 42); awardXp(state, 3);
      state.currentActivity = "fresh and tidy"; title = "Fresh and tidy"; detail = "A little care made your companion feel fresh."; memory = "Had a freshen-up"; break;
    case "train":
      state.needs.energy = clamp(state.needs.energy - 8); state.needs.fun = clamp(state.needs.fun + 5);
      awardXp(state, 14); state.currentActivity = "learning a trick";
      title = "A new little trick"; detail = "Practice helped your companion learn."; memory = "Practised a new trick"; break;
    case "celebrate":
      state.needs.fun = clamp(state.needs.fun + 12); state.bond = clamp(state.bond + 2);
      awardXp(state, 12); state.currentActivity = "celebrating";
      title = "A little celebration"; detail = "You celebrated a small victory together."; memory = "Celebrated a little victory"; break;
    case "equip":
      if (!item || !state.unlockedItems.includes(item)) throw new Error("That accessory has not been unlocked");
      if (!state.equippedItems.includes(item)) state.equippedItems.push(item);
      title = "New look"; detail = "You changed your companion's accessories."; memory = `Tried on ${item}`; break;
    case "unequip":
      if (!item) throw new Error("Choose an accessory first");
      state.equippedItems = state.equippedItems.filter((value) => value !== item);
      title = "A comfy change"; detail = "You updated your companion's outfit."; memory = `Removed ${item}`; break;
    case "socialize": {
      if (!friend || typeof friend.id !== "string" || friend.id !== friend.id.trim()
        || !friend.id || friend.id.length > 128
        || typeof friend.name !== "string" || !friend.name.trim()
        || friend.name.length > 80) {
        throw new Error("Choose a valid companion friend first");
      }
      const friendName = friend.name.trim();
      const known = state.friends.find((entry) => entry.companionId === friend.id);
      if (known) known.affinity = clamp(known.affinity + 5);
      else {
        if (state.friends.length >= 100) throw new Error("Your companion's friend list is full");
        state.friends.push({ companionId: friend.id, name: friendName, affinity: 5 });
      }
      state.needs.fun = clamp(state.needs.fun + 14); state.bond = clamp(state.bond + 1);
      state.currentActivity = `visiting ${friendName}`;
      awardXp(state, 8); title = "A friend visit"; detail = `Your companion spent time with ${friendName}.`;
      memory = `Visited ${friendName}`; break;
    }
    default: throw new Error("Unsupported pet activity");
  }
  record(state, title, detail, memory);
  refreshMood(state);
  return state;
}

export function applyLocalRoutine(
  current: PetLifeSnapshot, wakeHour: number, sleepHour: number, playMinutes: number,
): PetLifeSnapshot {
  if (!Number.isInteger(wakeHour) || wakeHour < 0 || wakeHour > 23
      || !Number.isInteger(sleepHour) || sleepHour < 0 || sleepHour > 23
      || wakeHour === sleepHour
      || !Number.isInteger(playMinutes) || playMinutes < 5 || playMinutes > 90) {
    throw new Error("Choose valid routine times and a play duration between 5 and 90 minutes");
  }
  const state = normalizePetLifeSnapshot(current);
  state.routine = { wakeHour, sleepHour, playMinutes };
  const hour = new Date().getHours();
  const awake = wakeHour < sleepHour ? hour >= wakeHour && hour < sleepHour : hour >= wakeHour || hour < sleepHour;
  state.routinePhase = !awake ? "quiet time" : (hour + 24 - wakeHour) % 24 < 2 ? "morning hello" : "little adventures";
  record(state, "Routine updated", "Your companion's daily rhythm was updated.", "A new daily routine was set");
  return state;
}

export function applyLocalHomeTheme(current: PetLifeSnapshot, theme: string): PetLifeSnapshot {
  const allowed = ["cozy", "meadow", "moonlit", "sunny", "rainy"];
  if (!allowed.includes(theme)) throw new Error("Choose a supported home theme");
  const state = normalizePetLifeSnapshot(current);
  state.homeTheme = theme;
  record(state, "Home refreshed", `Your companion's home is now ${theme}.`, `Made a home in the ${theme} theme`);
  return state;
}
