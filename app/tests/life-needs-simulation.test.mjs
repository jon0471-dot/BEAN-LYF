import test from "node:test"; import assert from "node:assert/strict"; import {simulateNeeds,satisfyNeed} from "../src/life-systems/needs-simulation.mjs";
test("needs decay is bounded and deterministic",()=>{assert.deepEqual(simulateNeeds({hunger:100,energy:50,fun:0,cleanliness:90},10),{hunger:97.8,energy:48.8,fun:0,cleanliness:89.2});});
test("need actions clamp and reject invalid input",()=>{assert.equal(satisfyNeed({hunger:95},"hunger",20).hunger,100);assert.throws(()=>satisfyNeed({},"mood",2));});
