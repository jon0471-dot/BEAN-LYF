function validId(value){return typeof value==="string"&&/^[a-zA-Z0-9._-]{1,128}$/.test(value);}
function time(value){const parsed=Date.parse(value);return Number.isFinite(parsed)?parsed:null;}
export function createSocialVisitSession({id,hostId,guestId,startedAt}) {
  const start=time(startedAt);
  if(!validId(id)||!validId(hostId)||!validId(guestId)||hostId===guestId) throw new Error("visit identities are invalid");
  if(start===null) throw new Error("visit start time is invalid");
  return {id,hostId,guestId,startedAt:new Date(start).toISOString(),endedAt:null};
}
export function closeSocialVisitSession(session,endedAt) {
  if(!session||session.endedAt!==null) throw new Error("visit session is already closed or invalid");
  const start=time(session.startedAt),end=time(endedAt);
  if(start===null||end===null||end<start) throw new Error("visit end time is invalid");
  if(end-start>2*3600000) throw new Error("visit exceeds the two-hour session limit");
  return {...session,endedAt:new Date(end).toISOString()};
}
