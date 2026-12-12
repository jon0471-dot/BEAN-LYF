const RULES=Object.freeze({sleep:["rest","nap"],play:["play","train","explore"],care:["groom"],feeding:["feed"],lounge:["greet","pose","rest"]});
export function allowedZoneActions(zoneId) {
  if(!Object.hasOwn(RULES,zoneId)) return [];
  return [...RULES[zoneId]];
}
export function isRoomActionAllowed(zoneId,action) {
  return typeof action==="string"&&allowedZoneActions(zoneId).includes(action);
}
export function validateRoomAction(zoneId,action) {
  const allowed=allowedZoneActions(zoneId);
  return {valid:allowed.includes(action),allowedActions:allowed};
}
