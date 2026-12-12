import test from "node:test";import assert from "node:assert/strict";
import {summarizeCareEvents} from "../src/life-systems/care-insights.mjs";
test("care summaries count local actions in a fixed window",()=>{const r=summarizeCareEvents([{action:"play",occurredAt:900},{action:"feed",occurredAt:950},{action:"play",occurredAt:990}],{nowMs:1000,windowMs:200});assert.equal(r.total,3);assert.deepEqual(r.byAction,[{action:"play",count:2},{action:"feed",count:1}]);});
test("old events are excluded and no activity is represented honestly",()=>assert.deepEqual(summarizeCareEvents([{action:"play",occurredAt:1}],{nowMs:10000,windowMs:100}),{total:0,latestAt:null,byAction:[]}));
test("future or malformed events are rejected",()=>assert.throws(()=>summarizeCareEvents([{action:"play",occurredAt:1001}],{nowMs:1000}),/invalid/));
