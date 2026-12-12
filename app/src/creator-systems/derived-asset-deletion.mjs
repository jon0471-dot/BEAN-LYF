export function planDerivedAssetDeletion(assets,rootId) {
  if(!Array.isArray(assets)||assets.length>10000) throw new Error("asset list is invalid");
  if(typeof rootId!=="string"||!rootId) throw new Error("root asset ID is invalid");
  const byId=new Map();
  for(const a of assets) {
    if(!a||typeof a.id!=="string"||!a.id||byId.has(a.id)||!Array.isArray(a.sourceAssetIds)||a.sourceAssetIds.some(x=>typeof x!=="string")) throw new Error("asset relationship data is invalid");
    byId.set(a.id,a);
  }
  if(!byId.has(rootId)) throw new Error("root asset does not exist");
  const dependents=new Map([...byId.keys()].map(id=>[id,[]]));
  for(const a of assets) for(const parent of a.sourceAssetIds) if(dependents.has(parent)) dependents.get(parent).push(a.id);
  const ordered=[],visiting=new Set(),visited=new Set();
  function visit(id) {
    if(visiting.has(id)) throw new Error("asset dependency cycle detected");
    if(visited.has(id)) return;
    visiting.add(id);
    for(const child of dependents.get(id)||[]) visit(child);
    visiting.delete(id);visited.add(id);ordered.push(id);
  }
  visit(rootId);
  return {rootId,deleteOrder:ordered,affectedCount:ordered.length,requiresOwnerConfirmation:true};
}
