import test from "node:test"; import assert from "node:assert/strict";
import { groomCompanion, groomingReminder } from "../src/life-systems/grooming-care.mjs";
test("grooming rejects invalid cleanliness and energy meters",()=>{assert.throws(()=>groomCompanion({cleanliness:101,energy:50},"brush"),TypeError);assert.throws(()=>groomCompanion({cleanliness:30,energy:-1},"brush"),TypeError);});
test("grooming reminder rejects values outside its meter",()=>{assert.throws(()=>groomingReminder(-1),TypeError);assert.throws(()=>groomingReminder(101),TypeError);});
test("valid grooming preserves existing energy costs and caps cleanliness",()=>{const result=groomCompanion({cleanliness:90,energy:50},"brush");assert.equal(result.cleanliness,100);assert.equal(result.energy,46);});
