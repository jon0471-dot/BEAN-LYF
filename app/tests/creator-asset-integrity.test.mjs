import test from "node:test";import assert from "node:assert/strict";import {createHash} from "node:crypto";
import {verifyAssetBytes} from "../src/creator-systems/asset-integrity.mjs";
const png=Buffer.from([137,80,78,71,13,10,26,10,0,1]);
test("asset verifier checks byte signature and digest",()=>{const sha=createHash("sha256").update(png).digest("hex");assert.deepEqual(verifyAssetBytes(png,{expectedSha256:sha,expectedMediaType:"image/png"}),{valid:true,detectedMediaType:"image/png",sha256:sha,byteLength:10});});
test("mismatched media and checksum fail validation",()=>{assert.equal(verifyAssetBytes(png,{expectedMediaType:"image/jpeg"}).valid,false);assert.equal(verifyAssetBytes(png,{expectedMediaType:"image/png",expectedSha256:"0".repeat(64)}).valid,false);});
test("empty, oversized and unsupported inputs are rejected",()=>{assert.throws(()=>verifyAssetBytes(Buffer.alloc(0),{expectedMediaType:"image/png"}),/byte length/);assert.throws(()=>verifyAssetBytes(png,{expectedMediaType:"image/png",maxBytes:1}),/byte length/);assert.throws(()=>verifyAssetBytes(png,{expectedMediaType:"text/plain"}),/unsupported/);});
