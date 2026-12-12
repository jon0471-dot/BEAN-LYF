import test from "node:test"; import assert from "node:assert/strict";
import { applyBondEvent, bondMilestone } from "../src/life-systems/bond-progression.mjs";
test("bond event rejects out-of-range stored scores",()=>{assert.throws(()=>applyBondEvent(-1,"pet",1),TypeError);assert.throws(()=>applyBondEvent(101,"pet",1),TypeError);});
test("bond event timestamps must be safe and non-negative",()=>{assert.throws(()=>applyBondEvent(50,"pet",-1),TypeError);assert.throws(()=>applyBondEvent(50,"pet",NaN),TypeError);});
test("bond milestone validates the meter range",()=>{assert.throws(()=>bondMilestone(-1),TypeError);assert.throws(()=>bondMilestone(101),TypeError);});
test("valid bond gains remain capped at the maximum",()=>{assert.equal(applyBondEvent(99,"play",1).score,100);assert.equal(applyBondEvent(1,"neglect",1).score,0);assert.equal(bondMilestone(80),80);});
