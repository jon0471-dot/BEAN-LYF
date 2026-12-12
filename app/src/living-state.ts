// Local, deterministic presentation states. No generated speech, mood inference or OS activity tracking.
export type LivingMood = "idle" | "curious" | "happy" | "excited" | "comfort" | "sleeping";
export type LivingEvent = "pet" | "nap" | "wake" | "attention" | "settle";
export interface LivingState { mood: LivingMood; touches: number; }

const MOODS = new Set<LivingMood>(["idle", "curious", "happy", "excited", "comfort", "sleeping"]);
const EVENTS = new Set<LivingEvent>(["pet", "nap", "wake", "attention", "settle"]);
const MAX_TOUCHES = Number.MAX_SAFE_INTEGER;

function validState(state: unknown): state is LivingState {
  if (state === null || typeof state !== "object" || Array.isArray(state)) return false;
  const value = state as Record<string, unknown>;
  return Object.hasOwn(value, "mood") && MOODS.has(value.mood as LivingMood)
    && Object.hasOwn(value, "touches") && Number.isSafeInteger(value.touches)
    && Number(value.touches) >= 0;
}

export function initialLivingState(resting: boolean): LivingState {
  if (typeof resting !== "boolean") throw new TypeError("resting state must be boolean");
  return { mood: resting ? "sleeping" : "idle", touches: 0 };
}

export function transitionLiving(state: LivingState, event: LivingEvent, personality: string): LivingState {
  if (!validState(state) || typeof event !== "string" || !EVENTS.has(event)
    || typeof personality !== "string") {
    throw new TypeError("invalid companion living-state transition");
  }
  if (event === "nap") return { ...state, mood: "sleeping" };
  if (event === "wake") return { ...state, mood: "idle" };
  if (event === "settle") return state.mood === "sleeping" ? state : { ...state, mood: "idle" };
  if (state.mood === "sleeping") return state;
  if (event === "attention") return state.mood === "idle" ? { ...state, mood: "curious" } : state;
  const touches = state.touches >= MAX_TOUCHES ? MAX_TOUCHES : state.touches + 1;
  const calm = /gentle|calm|shy|quiet|caring/i.test(personality);
  return {
    touches,
    mood: touches % 4 === 0 ? (calm ? "comfort" : "excited")
      : touches % 3 === 0 ? "curious" : "happy",
  };
}

export function moodMessage(mood: LivingMood, name: string): string {
  if (typeof mood !== "string" || !MOODS.has(mood)
    || typeof name !== "string" || !name.trim() || name.length > 80) {
    throw new TypeError("invalid companion mood message");
  }
  const safeName = name.trim();
  switch (mood) {
    case "sleeping": return `${safeName} is taking a quiet nap.`;
    case "curious": return `${safeName} looks over with interest.`;
    case "happy": return `${safeName} enjoyed that little hello.`;
    case "excited": return `${safeName} is excited to see you again!`;
    case "comfort": return `${safeName} settles in close for a quiet moment.`;
    default: return `${safeName} is here with you.`;
  }
}
