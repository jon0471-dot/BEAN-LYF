const cap=n=>Math.max(0,Math.min(100,n));
export function applyBondEvent(bond,event,at=Date.now()){const gains={greet:1,pet:2,feed:2,play:3,train:2,comfort:3,neglect:-1};if(!Object.hasOwn(gains,event)||!Number.isFinite(bond)||!Number.isFinite(at))throw new TypeError("invalid bond event");const score=cap(bond+gains[event]);return Object.freeze({score,tier:score>=80?"soulmate":score>=55?"close":score>=25?"growing":"new",event,recordedAt:at});}
export function bondMilestone(score){if(!Number.isFinite(score))throw new TypeError("invalid score");return [25,55,80].filter(n=>score>=n).at(-1)??0;}
