function safePath(value) {
  if(typeof value!=="string"||value.length<1||value.length>512||value.startsWith("/")||value.includes("\\")||value.includes("\0")) return false;
  const parts=value.split("/");
  const device=/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
  return parts.every(p=>p&&p!=="."&&p!==".."&&!p.endsWith(".")&&!p.endsWith(" ")&&!device.test(p));
}
export function validatePortableManifest(value,{maxFiles=5000,maxTotalBytes=1024*1024*1024}={}) {
  const errors=[];
  if(!value||typeof value!=="object"||Array.isArray(value)) return {valid:false,errors:["manifest must be an object"],totalBytes:0};
  if(value.format!=="bean-lyf-export"||value.version!==1) errors.push("manifest format or version is unsupported");
  if(typeof value.createdAt!=="string"||!Number.isFinite(Date.parse(value.createdAt))) errors.push("manifest creation time is invalid");
  if(!Array.isArray(value.files)||value.files.length>maxFiles) return {valid:false,errors:[...errors,"manifest file list is invalid"],totalBytes:0};
  const paths=new Set();let totalBytes=0;
  for(const file of value.files) {
    if(!file||typeof file!=="object"||!safePath(file.path)||paths.has(file.path)) {errors.push("manifest contains an unsafe or duplicate path");continue;}
    paths.add(file.path);
    if(!Number.isSafeInteger(file.byteLength)||file.byteLength<0) errors.push("manifest file size is invalid");
    else totalBytes+=file.byteLength;
    if(typeof file.sha256!=="string"||!/^[0-9a-f]{64}$/.test(file.sha256)) errors.push("manifest file checksum is invalid");
  }
  if(!Number.isSafeInteger(totalBytes)||totalBytes>maxTotalBytes) errors.push("manifest total size exceeds its limit");
  return {valid:errors.length===0,errors,totalBytes};
}
