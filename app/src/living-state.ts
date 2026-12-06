// Local, deterministic presentation states. No generated speech, mood inference or OS activity tracking.
export type LivingMood = "idle" | "curious" | "happy" | "excited" | "comfort" | "sleeping";
export type LivingEvent = "pet" | "nap" | "wake" | "attention" | "settle";
export interface LivingState { mood: LivingMood; touches: number; }

export function initialLivingState(resting: boolean): LivingState {
  return { mood: resting ? "sleeping" : "idle", touches: 0 };
}

export function transitionLiving(state: LivingState, event: LivingEvent, personality: string): LivingState {
  if (event === "nap") return { ...state, mood: "sleeping" };
  if (event === "wake") return { ...state, mood: "idle" };
  if (event === "settle") return state.mood === "sleeping" ? state : { ...state, mood: "idle" };
  if (state.mood === "sleeping") return state;
  if (event === "attention") return state.mood === "idle" ? { ...state, mood: "curious" } : state;
  const touches = state.touches + 1;
  const calm = /gentle|calm|shy|quiet|caring/i.test(personality);
  return { touches, mood: touches % 4 === 0 ? (calm ? "comfort" : "excited")
    : touches % 3 === 0 ? "curious" : "happy" };
}

export function moodMessage(mood: LivingMood, name: string): string {
  switch (mood) {
    case "sleeping": return `${name} is taking a quiet nap.`;
    case "curious": return `${name} looks over with interest.`;
    case "happy": return `${name} enjoyed that little hello.`;
    case "excited": return `${name} is excited to see you again!`;
    case "comfort": return `${name} settles in close for a quiet moment.`;
    default: return `${name} is here with you.`;
  }
}
