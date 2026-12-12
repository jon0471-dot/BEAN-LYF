import test from "node:test"; import assert from "node:assert/strict";
import { recordPreference, preferenceWeight } from "../src/life-systems/creature-preferences.mjs";
test("preference signals cannot mutate the score object prototype",()=>{const profile=recordPreference({},"__proto__",2);assert.equal(preferenceWeight(profile,"__proto__"),2);assert.equal(Object.getPrototypeOf(profile.scores),null);});
test("preference profiles reject malformed score maps and negative scores",()=>{assert.throws(()=>recordPreference({scores:[]},"play"),TypeError);assert.throws(()=>recordPreference({scores:{play:-1}},"play"),TypeError);});
test("preference signals and increments remain bounded",()=>{assert.throws(()=>recordPreference({},"x".repeat(121)),TypeError);assert.throws(()=>recordPreference({},"play",11),TypeError);});
test("valid preferences accumulate and retain deterministic ranking",()=>{let profile=recordPreference({},"gentle-play",2);profile=recordPreference(profile,"gentle-play",1);assert.equal(preferenceWeight(profile,"gentle-play"),3);assert.deepEqual(profile.topPreferences,["gentle-play"]);});
