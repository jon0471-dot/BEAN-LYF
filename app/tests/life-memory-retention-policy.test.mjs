import test from "node:test";import assert from "node:assert/strict";
import {applyMemoryRetention} from "../src/life-systems/memory-retention-policy.mjs";
test("old unpinned memories expire but pinned memories survive",()=>{const r=applyMemoryRetention([{id:"old",createdAt:1},{id:"pin",createdAt:1},{id:"new",createdAt:172800000}],{nowMs:172800001,maxAgeDays:1,maxEntries:3,pinnedIds:["pin"]});assert.deepEqual(r.map(x=>x.id),["pin","new"]);});
test("retention bounds total entries and sorts newest first",()=>{const r=applyMemoryRetention([{id:"a",createdAt:10},{id:"b",createdAt:30},{id:"c",createdAt:20}],{nowMs:40,maxEntries:2,maxAgeDays:10});assert.deepEqual(r.map(x=>x.id),["b","c"]);});
test("missing pinned entries and duplicate IDs are rejected",()=>{assert.throws(()=>applyMemoryRetention([],{pinnedIds:["x"]}),/does not exist/);assert.throws(()=>applyMemoryRetention([{id:"x",createdAt:1},{id:"x",createdAt:2}],{nowMs:3}),/invalid/);});
