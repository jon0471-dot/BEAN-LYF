export function filterCollection(items,{query="",tags=[],kind=null,favorite=null,sort="recent"}={}) {
  if(!Array.isArray(items)||items.length>50000) throw new Error("collection must be a bounded array");
  if(typeof query!=="string"||query.length>200) throw new Error("collection query is invalid");
  if(!Array.isArray(tags)||tags.length>24||tags.some(t=>typeof t!=="string")) throw new Error("collection tags are invalid");
  if(kind!==null&&typeof kind!=="string") throw new Error("collection kind is invalid");
  if(favorite!==null&&typeof favorite!=="boolean") throw new Error("favorite filter is invalid");
  if(!["recent","name"].includes(sort)) throw new Error("collection sort is unsupported");
  const q=query.trim().toLocaleLowerCase("en"),required=tags.map(t=>t.trim().toLocaleLowerCase("en")).filter(Boolean);
  const selected=items.filter(item=>{
    if(!item||typeof item!=="object"||typeof item.id!=="string"||typeof item.name!=="string") throw new Error("collection item is invalid");
    const text=(item.name+" "+(typeof item.description==="string"?item.description:"")).toLocaleLowerCase("en");
    const itemTags=Array.isArray(item.tags)?item.tags.map(t=>String(t).toLocaleLowerCase("en")):[];
    return (!q||text.includes(q))&&(!kind||item.kind===kind)&&(favorite===null||item.favorite===favorite)&&required.every(t=>itemTags.includes(t));
  });
  return selected.sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):((b.updatedAt??0)-(a.updatedAt??0))||a.id.localeCompare(b.id));
}
