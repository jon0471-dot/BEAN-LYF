import test from "node:test"; import assert from "node:assert/strict";
import { sleepRecovery } from "../src/life-systems/sleep-cycle.mjs";
test("sleep recovery rejects energy below and above the meter range",()=>{assert.throws(()=>sleepRecovery(-1,120),TypeError);assert.throws(()=>sleepRecovery(101,120),TypeError);});
test("sleep recovery rejects invalid duration and quality",()=>{assert.throws(()=>sleepRecovery(50,-1),TypeError);assert.throws(()=>sleepRecovery(50,120,1.1),TypeError);});
test("valid sleep recovery remains capped at full energy",()=>{const result=sleepRecovery(95,120,1);assert.equal(result.energy,100);assert.equal(result.recovered,5);});
