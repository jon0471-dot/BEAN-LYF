export function validateRoomZones(zones) {
  if(!Array.isArray(zones)||zones.length>32) return {valid:false,errors:["room zones must be a bounded array"]};
  const errors=[],ids=new Set();
  for(const zone of zones) {
    if(!zone||typeof zone!=="object"||typeof zone.id!=="string"||!/^[a-z0-9._-]{1,64}$/i.test(zone.id)||ids.has(zone.id)) {errors.push("room zone identity is invalid or duplicated");continue;}
    ids.add(zone.id);
    if(typeof zone.label!=="string"||!zone.label.trim()||zone.label.length>80) errors.push("room zone label is invalid");
    for(const field of ["x","y","width","height"]) if(!Number.isFinite(zone[field])||zone[field]<0||zone[field]>1) errors.push("room zone "+field+" is outside normalized bounds");
    if(Number.isFinite(zone.x)&&Number.isFinite(zone.width)&&zone.x+zone.width>1) errors.push("room zone exceeds right boundary");
    if(Number.isFinite(zone.y)&&Number.isFinite(zone.height)&&zone.y+zone.height>1) errors.push("room zone exceeds bottom boundary");
    if(zone.width===0||zone.height===0) errors.push("room zone must have visible area");
  }
  return {valid:errors.length===0,errors};
}
export function findRoomZone(zones,x,y) {
  const valid=validateRoomZones(zones);
  if(!valid.valid) throw new Error(valid.errors.join("; "));
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1||y<0||y>1) throw new Error("room point is outside normalized bounds");
  return zones.find(z=>x>=z.x&&x<=z.x+z.width&&y>=z.y&&y<=z.y+z.height)??null;
}
