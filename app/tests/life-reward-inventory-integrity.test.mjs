import test from "node:test"; import assert from "node:assert/strict";
import { grantReward, equipReward } from "../src/life-systems/reward-inventory.mjs";
test("reward grant rejects corrupt and duplicate inventory records",()=>{assert.throws(()=>grantReward([null],"star"),TypeError);assert.throws(()=>grantReward([{id:"star",quantity:1},{id:"star",quantity:2}],"star"),TypeError);});
test("reward grant validates item IDs and quantities",()=>{assert.throws(()=>grantReward([]," ",1),TypeError);assert.throws(()=>grantReward([],"star",0),TypeError);});
test("equipment rejects invalid slot identifiers and malformed inventory",()=>{assert.throws(()=>equipReward([{id:"hat",quantity:1}],{},"hat","__proto__"),Error);assert.throws(()=>equipReward([{id:"hat",quantity:-1}],{},"hat"),TypeError);});
test("valid rewards continue to stack within the item cap",()=>{assert.equal(grantReward([{id:"star",quantity:998}],"star",3)[0].quantity,999);assert.equal(equipReward([{id:"hat",quantity:1}],{},"hat").accessory,"hat");});
