import {createHash} from "node:crypto";
const TYPES=new Set(["image/png","image/jpeg","image/webp","image/svg+xml"]);
function detect(bytes) {
  if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255) return "image/jpeg";
  if(bytes.length>=12&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP") return "image/webp";
  const text=bytes.toString("utf8").replace(/^\uFEFF/,"").trimStart();
  if(/^<svg(?:\s|>)/i.test(text)||/^<\?xml[^>]*>\s*<svg(?:\s|>)/i.test(text)) return "image/svg+xml";
  return null;
}
export function verifyAssetBytes(input,{expectedSha256,expectedMediaType,maxBytes=25*1024*1024}={}) {
  const bytes=Buffer.isBuffer(input)?input:input instanceof Uint8Array?Buffer.from(input):null;
  if(!bytes) throw new Error("asset bytes must be a Buffer or Uint8Array");
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>250*1024*1024) throw new Error("asset size limit is invalid");
  if(bytes.length===0||bytes.length>maxBytes) throw new Error("asset byte length is outside the allowed range");
  if(!TYPES.has(expectedMediaType)) throw new Error("asset media type is unsupported");
  const detected=detect(bytes),sha256=createHash("sha256").update(bytes).digest("hex");
  return {valid:detected===expectedMediaType&&(!expectedSha256||sha256===expectedSha256),detectedMediaType:detected,sha256,byteLength:bytes.length};
}
