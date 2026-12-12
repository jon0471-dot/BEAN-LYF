import test from "node:test";
import assert from "node:assert/strict";
import { isQuietHours, normalizeQuietHours } from "../src/life-systems/quiet-hours-policy.mjs";
test("overnight quiet hours cross midnight safely",()=>{const q={enabled:true,startMinute:1320,endMinute:420};assert.equal(isQuietHours(q,30),true);assert.equal(isQuietHours(q,500),false);});
test("disabled schedule never suppresses output",()=>assert.equal(isQuietHours({enabled:false},60),false));
test("zero-length enabled schedule and invalid local time are rejected",()=>{assert.throws(()=>normalizeQuietHours({enabled:true,startMinute:10,endMinute:10}),/non-zero/);assert.throws(()=>isQuietHours({},1440),/minute/);});
