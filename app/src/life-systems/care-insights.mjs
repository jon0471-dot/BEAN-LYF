export function summarizeCareEvents(events,{nowMs=Date.now(),windowMs=7*86400000}={}) {
  if(!Array.isArray(events)||events.length>5000) throw new Error("care events must be a bounded array");
  if(!Number.isSafeInteger(nowMs)||nowMs<0||!Number.isSafeInteger(windowMs)||windowMs<1||windowMs>90*86400000) throw new Error("care insight time window is invalid");
  const recent=[];
  for(const event of events) {
    if(!event||typeof event!=="object"||typeof event.action!=="string"||!/^[a-z][a-z0-9_-]{0,39}$/.test(event.action)||!Number.isSafeInteger(event.occurredAt)||event.occurredAt<0||event.occurredAt>nowMs) throw new Error("care event is invalid");
    if(nowMs-event.occurredAt<windowMs) recent.push(event);
  }
  const counts={};
  for(const event of recent) counts[event.action]=(counts[event.action]??0)+1;
  const byAction=Object.entries(counts).map(([action,count])=>({action,count})).sort((a,b)=>b.count-a.count||a.action.localeCompare(b.action));
  return {total:recent.length,latestAt:recent.reduce((latest,e)=>Math.max(latest,e.occurredAt),0)||null,byAction};
}
