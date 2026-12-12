import test from "node:test"; import assert from "node:assert/strict";
import { assessWellness, wellnessMessage } from "../src/life-systems/wellness-monitor.mjs";
const healthy={hunger:80,energy:80,fun:80,cleanliness:80};
test("wellness monitor rejects out-of-range needs",()=>{assert.throws(()=>assessWellness({...healthy,hunger:101},100,200),TypeError);assert.throws(()=>assessWellness({...healthy,energy:-1},100,200),TypeError);});
test("wellness monitor requires safe non-negative timestamps",()=>{assert.throws(()=>assessWellness(healthy,-1,200),TypeError);assert.throws(()=>assessWellness(healthy,100,NaN),TypeError);});
test("wellness monitor rejects a malformed report before formatting",()=>{assert.throws(()=>wellnessMessage({status:"unknown"}),TypeError);});
test("valid wellness snapshot remains non-medical and deterministic",()=>{const result=assessWellness({...healthy,hunger:10},100,200);assert.equal(result.status,"needs-attention");assert.equal(result.medicalAdvice,false);assert.match(wellnessMessage(result),/needs/);});
