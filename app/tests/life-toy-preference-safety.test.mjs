import test from "node:test"; import assert from "node:assert/strict";
import { recordToyPlay, toyRecommendation } from "../src/life-systems/toy-preferences.mjs";
test("toy preference map safely stores prototype-like IDs",()=>{const profile=recordToyPlay({},"__proto__");assert.equal(profile.plays["__proto__"],1);assert.equal(Object.getPrototypeOf(profile.plays),null);});
test("toy preference rejects malformed score maps and counters",()=>{assert.throws(()=>recordToyPlay({plays:[]},"ball"),TypeError);assert.throws(()=>recordToyPlay({plays:{ball:-1}},"ball"),TypeError);});
test("toy preference validates IDs and completed flags",()=>{assert.throws(()=>recordToyPlay({},""),TypeError);assert.throws(()=>recordToyPlay({},"ball","yes"),TypeError);});
test("toy recommendation validates catalog and ranks least-used toys",()=>{assert.throws(()=>toyRecommendation({},["ball",null]),TypeError);assert.equal(toyRecommendation({plays:{ball:4}},["ball","puzzle"]),"puzzle");});
