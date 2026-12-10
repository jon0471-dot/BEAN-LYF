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
  const state = JSON.parse(JSON.stringify(current)) as PetLifeSnapshot;
  state.totalInteractions += 1;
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
      state.toyPlayCount += 1;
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
    case "socialize":
      if (!friend) throw new Error("Choose another companion first");
      if (friend.id === "") throw new Error("Choose another companion first");
      const known = state.friends.find((entry) => entry.companionId === friend.id);
      if (known) known.affinity = clamp(known.affinity + 5);
      else state.friends.push({ companionId: friend.id, name: friend.name, affinity: 5 });
      state.needs.fun = clamp(state.needs.fun + 14); state.bond = clamp(state.bond + 1);
      state.currentActivity = `visiting ${friend.name}`;
      awardXp(state, 8); title = "A friend visit"; detail = `Your companion spent time with ${friend.name}.`;
      memory = `Visited ${friend.name}`; break;
    default: throw new Error("Unsupported pet activity");
  }
  record(state, title, detail, memory);
  refreshMood(state);
  return state;
}

export function applyLocalRoutine(
  current: PetLifeSnapshot, wakeHour: number, sleepHour: number, playMinutes: number,
): PetLifeSnapshot {
  if (wakeHour < 0 || wakeHour > 23 || sleepHour < 0 || sleepHour > 23 ||
      wakeHour === sleepHour || playMinutes < 5 || playMinutes > 90) {
    throw new Error("Choose valid routine times and a play duration between 5 and 90 minutes");
  }
  const state = JSON.parse(JSON.stringify(current)) as PetLifeSnapshot;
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
  const state = JSON.parse(JSON.stringify(current)) as PetLifeSnapshot;
  state.homeTheme = theme;
  record(state, "Home refreshed", `Your companion's home is now ${theme}.`, `Made a home in the ${theme} theme`);
  return state;
}
