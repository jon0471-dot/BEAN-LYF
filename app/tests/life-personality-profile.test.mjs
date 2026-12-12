import test from "node:test";
import assert from "node:assert/strict";
import { normalizePersonalityProfile, dominantPersonalityTraits } from "../src/life-systems/personality-profile.mjs";
test("missing traits receive neutral defaults",()=>assert.deepEqual(normalizePersonalityProfile({warmth:80}),{warmth:80,curiosity:50,playfulness:50,independence:50,expressiveness:50}));
test("trait bounds and unknown fields are rejected",()=>{assert.throws(()=>normalizePersonalityProfile({warmth:101}),/integer/);assert.throws(()=>normalizePersonalityProfile({mystery:1}),/unsupported/);});
test("dominant traits use stable tie ordering",()=>assert.deepEqual(dominantPersonalityTraits({warmth:80,curiosity:80},2),["warmth","curiosity"]));
