const ACTIONS = Object.freeze({
  animal: ["pet", "feed", "play", "groom", "train", "rest"],
  creature: ["greet", "play", "explore", "bond", "rest"],
  fictional: ["greet", "chat", "pose", "play", "rest"],
  human_avatar: ["greet", "chat", "pose", "rest"],
});
export const SPECIES_KINDS = Object.freeze(Object.keys(ACTIONS));
export function speciesActions(kind) {
  if (!Object.hasOwn(ACTIONS, kind)) throw new Error("unsupported companion kind");
  return [...ACTIONS[kind]];
}
export function isSpeciesActionAllowed(kind, action) {
  if (typeof action !== "string" || !action.trim()) return false;
  return Object.hasOwn(ACTIONS, kind) && ACTIONS[kind].includes(action);
}
export function validateSpeciesAction(kind, action) {
  return { valid: isSpeciesActionAllowed(kind, action), supportedActions: speciesActions(kind) };
}
