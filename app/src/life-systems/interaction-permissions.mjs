const ACTIONS=["pet","feed","play","groom","train","chat","show-notification","read-active-window","send-network-request"];
const SENSITIVE=new Set(["show-notification","read-active-window","send-network-request"]);
export function normalizeInteractionPermissions(input={}) {
  if(!input||typeof input!=="object"||Array.isArray(input)) throw new Error("permissions must be an object");
  if(Object.keys(input).some(k=>!ACTIONS.includes(k))) throw new Error("unknown interaction permission");
  const permissions={};
  for(const action of ACTIONS) permissions[action]=input[action]===true;
  for(const action of SENSITIVE) if(input[action]!==true) permissions[action]=false;
  return permissions;
}
export function isInteractionAllowed(permissions, action, {ownerInitiated=false}={}) {
  const p=normalizeInteractionPermissions(permissions);
  if(!ACTIONS.includes(action)) return false;
  if(SENSITIVE.has(action)&&!ownerInitiated) return false;
  return p[action];
}
