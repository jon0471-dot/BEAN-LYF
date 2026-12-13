export function applyMemoryRetention(memories,{nowMs=Date.now(),maxEntries=100,maxAgeDays=90,pinnedIds=[]}={}) {
  if(!Array.isArray(memories)||memories.length>10000) throw new Error("memory collection is invalid");
  if(!Number.isSafeInteger(nowMs)||nowMs<0||!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>1000||!Number.isInteger(maxAgeDays)||maxAgeDays<1||maxAgeDays>3650) throw new Error("memory retention limits are invalid");
  if(!Array.isArray(pinnedIds)||new Set(pinnedIds).size!==pinnedIds.length||pinnedIds.some(id=>typeof id!=="string")) throw new Error("pinned memory IDs are invalid");
  const byId=new Set();
  for(const item of memories) {
    if(!item||typeof item!=="object"||typeof item.id!=="string"||!item.id||byId.has(item.id)||!Number.isSafeInteger(item.createdAt)||item.createdAt<0||item.createdAt>nowMs) throw new Error("memory record is invalid");
    byId.add(item.id);
  }
  const pinned=new Set(pinnedIds);
  const pinnedRecords=memories.filter(item=>pinned.has(item.id));
  if(pinnedRecords.length!==pinned.size) throw new Error("pinned memory does not exist");
  if(pinnedRecords.length>maxEntries) throw new Error("pinned memories exceed the retention limit");
  const cutoff=nowMs-maxAgeDays*86400000;
  const fresh=memories.filter(item=>pinned.has(item.id)||item.createdAt>=cutoff)
    .sort((a,b)=>b.createdAt-a.createdAt||a.id.localeCompare(b.id));
  const keep=[...pinnedRecords,...fresh.filter(item=>!pinned.has(item.id)).slice(0,maxEntries-pinnedRecords.length)];
  // Pinned records have priority and remain grouped before the newest eligible records.
  return keep;
}
