import test from "node:test"; import assert from "node:assert/strict";
import { scoreHomeEnvironment, placeFurniture } from "../src/life-systems/home-environment.mjs";
test("home scoring rejects unsupported furniture identifiers",()=>{assert.throws(()=>scoreHomeEnvironment({theme:"cozy",furniture:["dragon-bed"]},{energy:20}),TypeError);});
test("home scoring rejects energy outside the 0-to-100 range",()=>{assert.throws(()=>scoreHomeEnvironment({theme:"cozy",furniture:["bed"]},{energy:101}),TypeError);});
test("furniture placement only accepts catalogued items",()=>{assert.throws(()=>placeFurniture(["bed"],"unknown-chair"),TypeError);assert.throws(()=>placeFurniture(["bad-item"],"rug"),TypeError);});
test("valid furniture placement remains unique and home scoring stable",()=>{assert.deepEqual(placeFurniture(["bed"],"bed"),["bed"]);assert.ok(scoreHomeEnvironment({theme:"cozy",furniture:["bed","lamp"]},{energy:10}).comfort>50);});
