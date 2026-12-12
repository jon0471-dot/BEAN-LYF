import test from "node:test";import assert from "node:assert/strict";
import {validateAssetLineage} from "../src/life-systems/asset-lineage.mjs";
test("lineage accepts a valid source chain",()=>assert.equal(validateAssetLineage([{id:"a",sourceAssetIds:[]},{id:"b",sourceAssetIds:["a"]}]).valid,true));
test("missing sources, self-links and cycles are rejected",()=>{assert.equal(validateAssetLineage([{id:"a",sourceAssetIds:["missing"]}]).valid,false);assert.equal(validateAssetLineage([{id:"a",sourceAssetIds:["a"]}]).valid,false);assert.equal(validateAssetLineage([{id:"a",sourceAssetIds:["b"]},{id:"b",sourceAssetIds:["a"]}]).valid,false);});
test("duplicate identities are rejected",()=>assert.equal(validateAssetLineage([{id:"x",sourceAssetIds:[]},{id:"x",sourceAssetIds:[]}]).valid,false));
