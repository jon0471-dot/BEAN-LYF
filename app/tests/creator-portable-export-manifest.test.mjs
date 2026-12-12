import test from "node:test";import assert from "node:assert/strict";
import {validatePortableManifest} from "../src/life-systems/portable-export-manifest.mjs";
const good={format:"bean-lyf-export",version:1,createdAt:"2026-12-01T00:00:00Z",files:[{path:"characters/fox.json",byteLength:32,sha256:"a".repeat(64)}]};
test("valid portable manifest reports a bounded total byte count",()=>assert.deepEqual(validatePortableManifest(good),{valid:true,errors:[],totalBytes:32}));
test("unsafe and duplicate relative paths are rejected",()=>{assert.equal(validatePortableManifest({...good,files:[...good.files,{...good.files[0],path:"../escape"}]}).valid,false);assert.equal(validatePortableManifest({...good,files:[...good.files,{...good.files[0]}]}).valid,false);});
test("oversize files and malformed checksums are rejected",()=>{assert.equal(validatePortableManifest({...good,files:[{path:"x.bin",byteLength:2048,sha256:"bad"}]},{maxTotalBytes:1024}).valid,false);});
