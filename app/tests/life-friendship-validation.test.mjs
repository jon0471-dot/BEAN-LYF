import test from "node:test"; import assert from "node:assert/strict";
import { updateFriendship, friendshipTier } from "../src/life-systems/friendship-network.mjs";
test("friendship update rejects malformed and duplicate persisted records",()=>{assert.throws(()=>updateFriendship([null],{id:"peer"}),TypeError);assert.throws(()=>updateFriendship([{id:"a",affinity:2},{id:"a",affinity:3}],{id:"a"}),TypeError);});
test("friendship update rejects invalid affinities but clamps large finite deltas",()=>{assert.throws(()=>updateFriendship([{id:"a",affinity:101}],{id:"a"}),TypeError);assert.equal(updateFriendship([],{id:"b"},200)[0].affinity,100);assert.equal(updateFriendship([],{id:"b"},-200)[0].affinity,0);assert.throws(()=>updateFriendship([],{id:"b"},Infinity),TypeError);});
test("friendship tier validates affinity meter range",()=>{assert.throws(()=>friendshipTier(-1),TypeError);assert.throws(()=>friendshipTier(101),TypeError);});
test("valid friendship updates remain capped and sorted",()=>{const result=updateFriendship([{id:"a",name:"A",affinity:95}],{id:"a"},5);assert.equal(result[0].affinity,100);assert.equal(friendshipTier(80),"best-friend");});
