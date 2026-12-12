import test from "node:test";import assert from "node:assert/strict";
import {createCareGoal,evaluateCareGoal} from "../src/life-systems/care-goals.mjs";
test("care goals evaluate a requested metric without diagnosis",()=>{const g=createCareGoal({id:"morning",metric:"energy",target:70,createdAt:"2026-12-01T00:00:00Z"});assert.equal(evaluateCareGoal(g,{energy:80}).complete,true);});
test("goals reject unsupported metrics and inverted dates",()=>{assert.throws(()=>createCareGoal({id:"x",metric:"health",target:50,createdAt:"2026-01-01"}),/metric/);assert.throws(()=>createCareGoal({id:"x",metric:"fun",target:50,createdAt:"2026-02-01",deadline:"2026-01-01"}),/deadline/);});
test("snapshot values stay within the meter range",()=>{const g=createCareGoal({id:"x",metric:"fun",target:50,createdAt:"2026-01-01"});assert.throws(()=>evaluateCareGoal(g,{fun:120}),/snapshot/);});
