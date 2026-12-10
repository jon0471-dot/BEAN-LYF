import test from "node:test";import assert from "node:assert/strict";import {deriveMood,moodCareHint} from "../src/life-systems/mood-engine.mjs";
test("mood reports deterministic cause and care hint",()=>{const r=deriveMood({hunger:10,energy:80,fun:80,cleanliness:80});assert.equal(r.mood,"hungry");assert.equal(r.reason,"hunger");assert.match(moodCareHint(r),/meal/);});
test("mood requires all needs",()=>assert.throws(()=>deriveMood({hunger:2})));
