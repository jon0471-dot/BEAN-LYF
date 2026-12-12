import test from "node:test"; import assert from "node:assert/strict";
import { planRoutine, validateRoutine } from "../src/life-systems/routine-planner.mjs";
test("routine validator requires the configured play duration",()=>{assert.equal(validateRoutine({wakeHour:8,sleepHour:22,playMinutes:0}),false);assert.equal(validateRoutine({wakeHour:8,sleepHour:22}),false);});
test("routine planner validates configured duration but preserves legacy schedules without it",()=>{assert.throws(()=>planRoutine({wakeHour:8,sleepHour:22,playMinutes:0},new Date(2026,0,1,10)),TypeError);assert.equal(planRoutine({wakeHour:8,sleepHour:22},new Date(2026,0,1,10)).awake,true);});
test("routine planner rejects malformed records and invalid dates",()=>{assert.throws(()=>planRoutine([],new Date()),TypeError);assert.throws(()=>planRoutine({wakeHour:8,sleepHour:22,playMinutes:20},new Date(NaN)),TypeError);});
test("valid overnight routines retain their expected awake state",()=>{assert.equal(planRoutine({wakeHour:20,sleepHour:7,playMinutes:20},new Date(2026,0,1,23)).awake,true);assert.equal(planRoutine({wakeHour:20,sleepHour:7,playMinutes:20},new Date(2026,0,1,12)).awake,false);});
