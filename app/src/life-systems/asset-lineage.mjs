export function validateAssetLineage(assets) {
  if(!Array.isArray(assets)||assets.length>10000) return {valid:false,errors:["asset collection is invalid"]};
  const byId=new Map(),errors=[];
  for(const asset of assets) {
    if(!asset||typeof asset!=="object"||typeof asset.id!=="string"||!/^[a-zA-Z0-9._-]{1,128}$/.test(asset.id)||byId.has(asset.id)) { errors.push("asset identity is invalid or duplicated"); continue; }
    if(!Array.isArray(asset.sourceAssetIds)||asset.sourceAssetIds.some(id=>typeof id!=="string")||new Set(asset.sourceAssetIds).size!==asset.sourceAssetIds.length) errors.push("asset source list is invalid");
    byId.set(asset.id,asset);
  }
  for(const [id,asset] of byId) for(const sourceId of Array.isArray(asset.sourceAssetIds)?asset.sourceAssetIds:[]) {
    if(sourceId===id) errors.push("asset cannot reference itself");
    else if(!byId.has(sourceId)) errors.push("asset source does not exist: "+sourceId);
  }
  const visiting=new Set(),visited=new Set();
  function visit(id) {
    if(visiting.has(id)) { errors.push("asset lineage contains a cycle"); return; }
    if(visited.has(id)) return;
    visiting.add(id);
    const current=byId.get(id);
    for(const parent of Array.isArray(current?.sourceAssetIds)?current.sourceAssetIds:[]) if(byId.has(parent)) visit(parent);
    visiting.delete(id);visited.add(id);
  }
  for(const id of byId.keys()) visit(id);
  return {valid:errors.length===0,errors:[...new Set(errors)]};
}
