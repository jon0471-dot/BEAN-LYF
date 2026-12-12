import test from "node:test";import assert from "node:assert/strict";
import {normalizeAssetTags,assetHasAllTags} from "../src/life-systems/asset-tags.mjs";
test("asset tags normalize case, whitespace and duplicates",()=>assert.deepEqual(normalizeAssetTags([" Cute ","cute","forest"]),["cute","forest"]));
test("tag filters require all requested values",()=>{assert.equal(assetHasAllTags(["cute","forest"],["cute"]),true);assert.equal(assetHasAllTags(["cute"],["cute","forest"]),false);});
test("unsafe and excessive tags are rejected",()=>{assert.throws(()=>normalizeAssetTags(["../private"]),/format/);assert.throws(()=>normalizeAssetTags(["a","b"],{maxTags:1}),/limit/);});
