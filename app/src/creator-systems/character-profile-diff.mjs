const FIELDS=["name","kind","description","appearance","artDirection","referenceAssetIds"];
function stable(value){if(Array.isArray(value))return "["+value.map(stable).join(",")+"]";if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stable(value[k])).join(",")+"}";return JSON.stringify(value);}
export function summarizeCharacterProfileChanges(before,after) {
  if(!before||!after||typeof before!=="object"||typeof after!=="object"||before.id!==after.id) throw new Error("profiles must describe the same character");
  const changedFields=FIELDS.filter(key=>stable(before[key])!==stable(after[key]));
  return {characterId:before.id,changed:changedFields.length>0,changedFields};
}
