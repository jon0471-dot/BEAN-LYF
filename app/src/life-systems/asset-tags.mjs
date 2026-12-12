export function normalizeAssetTags(values,{maxTags=24}={}) {
  if(!Array.isArray(values)||values.length>200) throw new Error("asset tags must be a bounded array");
  if(!Number.isInteger(maxTags)||maxTags<1||maxTags>100) throw new Error("tag limit is invalid");
  const normalized=[];
  for(const value of values) {
    if(typeof value!=="string") throw new Error("asset tag must be text");
    const tag=value.normalize("NFKC").trim().toLocaleLowerCase("en");
    if(!tag||tag.length>32||!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(tag)) throw new Error("asset tag format is invalid");
    if(!normalized.includes(tag)) normalized.push(tag);
  }
  if(normalized.length>maxTags) throw new Error("asset tag limit exceeded");
  return normalized;
}
export function assetHasAllTags(assetTags,requiredTags) {
  const have=new Set(normalizeAssetTags(assetTags));
  const required=normalizeAssetTags(requiredTags);
  return required.every(tag=>have.has(tag));
}
