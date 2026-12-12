import test from "node:test";import assert from "node:assert/strict";
import {filterCollection} from "../src/life-systems/collection-index.mjs";
const items=[{id:"a",name:"Cloud Fox",kind:"creature",tags:["soft","blue"],favorite:true,updatedAt:2},{id:"b",name:"Moss Cat",kind:"animal",tags:["green"],favorite:false,updatedAt:4}];
test("collection search composes query, tags, kind and favorite filters",()=>assert.deepEqual(filterCollection(items,{query:"fox",tags:["blue"],kind:"creature",favorite:true}).map(x=>x.id),["a"]));
test("sorting is deterministic",()=>assert.deepEqual(filterCollection(items,{sort:"name"}).map(x=>x.id),["a","b"]));
test("invalid filters and records are rejected",()=>{assert.throws(()=>filterCollection(items,{sort:"random"}),/sort/);assert.throws(()=>filterCollection([{id:3}],{}),/item/);});
