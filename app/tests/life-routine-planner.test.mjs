import test from "node:test";import assert from "node:assert/strict";import {planRoutine,validateRoutine} from "../src/life-systems/routine-planner.mjs";
test("routine handles overnight schedules",()=>{assert.equal(planRoutine({wakeHour:20,sleepHour:7},new Date(2026,0,1,23)).awake,true);assert.equal(planRoutine({wakeHour:20,sleepHour:7},new Date(2026,0,1,12)).awake,false);});
test("routine rejects equal wake and sleep times",()=>assert.equal(validateRoutine({wakeHour:8,sleepHour:8,playMinutes:20}),false));
