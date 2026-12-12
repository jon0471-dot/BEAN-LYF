import test from "node:test"; import assert from "node:assert/strict";
import { sleepRecovery } from "../src/life-systems/sleep-cycle.mjs";
test("sleep recovery rejects energy below and above the meter range",()=>{assert.throws(()=>sleepRecovery(-1,120),TypeError);assert.throws(()=>sleepRecovery(101,120),TypeError);});
test("sleep recovery rejects invalid duration and quality",()=>{assert.throws(()=>sleepRecovery(50,-1),TypeError);assert.throws(()=>sleepRecovery(50,120,1.1),TypeError);});
test("valid sleep recovery remains capped at full energy",()=>{const result=sleepRecovery(95,120,1);assert.equal(result.energy,100);assert.equal(result.recovered,5);});
test("sleep window includes the expected overnight boundary hours",()=>{const {sleepWindow}=require("../src/life-systems/sleep-cycle.mjs");assert.equal(sleepWindow(21,7,22),false);assert.equal(sleepWindow(22,7,22),true);assert.equal(sleepWindow(6,7,22),true);assert.equal(sleepWindow(7,7,22),false);});
