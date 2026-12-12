import test from "node:test";import assert from "node:assert/strict";
import {splitSharedPlayReward} from "../src/life-systems/shared-play-coordinator.mjs";
test("weighted reward shares conserve the full reward",()=>{const s=splitSharedPlayReward(10,[{id:"a",weight:1},{id:"b",weight:2}]);assert.equal(s.reduce((n,x)=>n+x.amount,0),10);assert.deepEqual(s,[{id:"a",amount:3},{id:"b",amount:7}]);});
test("remainder ties resolve by stable identity",()=>assert.deepEqual(splitSharedPlayReward(1,[{id:"b",weight:1},{id:"a",weight:1}]),[{id:"b",amount:0},{id:"a",amount:1}]));
test("duplicate participants and invalid totals are rejected",()=>{assert.throws(()=>splitSharedPlayReward(1,[{id:"x",weight:1},{id:"x",weight:1}]),/participant/);assert.throws(()=>splitSharedPlayReward(-1,[{id:"x",weight:1}]),/total/);});
