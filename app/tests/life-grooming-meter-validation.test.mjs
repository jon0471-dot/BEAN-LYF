import test from "node:test"; import assert from "node:assert/strict";
import { groomCompanion, groomingReminder } from "../src/life-systems/grooming-care.mjs";
test("grooming rejects invalid cleanliness and energy meters",()=>{assert.throws(()=>groomCompanion({cleanliness:101,energy:50},"brush"),TypeError);assert.throws(()=>groomCompanion({cleanliness:30,energy:-1},"brush"),TypeError);});
test("grooming reminder rejects values outside its meter",()=>{assert.throws(()=>groomingReminder(-1),TypeError);assert.throws(()=>groomingReminder(101),TypeError);});
test("valid grooming preserves existing energy costs and caps cleanliness",()=>{const result=groomCompanion({cleanliness:90,energy:50},"brush");assert.equal(result.cleanliness,100);assert.equal(result.energy,46);});

test("grooming requires an own cleanliness meter", () => {
  const inherited = Object.create({ cleanliness: 30, energy: 50 });
  assert.throws(() => groomCompanion(inherited, "brush"), TypeError);
});

test("grooming ignores inherited optional energy instead of trusting prototype state", () => {
  const inheritedEnergy = Object.create({ energy: 1 });
  inheritedEnergy.cleanliness = 30;
  const result = groomCompanion(inheritedEnergy, "brush");
  assert.equal(result.energy, 96);
  assert.equal(Object.hasOwn(result, "energy"), true);
});

test("grooming preserves own energy and rejects malformed own energy", () => {
  assert.equal(groomCompanion({ cleanliness: 30, energy: 50 }, "brush").energy, 46);
  assert.throws(() => groomCompanion({ cleanliness: 30, energy: Number.NaN }, "brush"), TypeError);
});
