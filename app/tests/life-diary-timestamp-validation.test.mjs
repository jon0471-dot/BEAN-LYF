import test from "node:test"; import assert from "node:assert/strict";
import { appendDiary, diaryByDay } from "../src/life-systems/diary-timeline.mjs";
test("diary grouping rejects invalid timestamps with a controlled error",()=>{assert.throws(()=>diaryByDay([{createdAt:NaN}]),TypeError);assert.throws(()=>diaryByDay([{createdAt:-1}]),TypeError);});
test("diary appends a distinct event when the clock moves backwards",()=>{const event={title:"Play",detail:"Ball time"};const first=appendDiary([],event,5000);assert.equal(appendDiary(first,event,1000).length,2);});
test("diary requires a safe ID and bounded event timestamps",()=>{assert.throws(()=>appendDiary([],{id:42,title:"Play",detail:"Ball"},1000),TypeError);assert.throws(()=>appendDiary([],{title:"Play",detail:"Ball"},-1),TypeError);});
test("nearby duplicate diary events remain coalesced",()=>{const event={title:"Play",detail:"Ball time"};const first=appendDiary([],event,5000);assert.equal(appendDiary(first,event,6000).length,1);});
test("diary rejects duplicate IDs and corrupt existing entries before append",()=>{const first=appendDiary([],{id:"same",title:"Play",detail:"Ball"},1000);assert.throws(()=>appendDiary(first,{id:"same",title:"Walk",detail:"Park"},5000),TypeError);assert.throws(()=>appendDiary([{id:"same",title:"Bad",detail:"Entry",createdAt:NaN}],{title:"New",detail:"Entry"},5000),TypeError);});
