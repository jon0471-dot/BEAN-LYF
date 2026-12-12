import test from "node:test"; import assert from "node:assert/strict";
import { rewardActivity, spendCoins } from "../src/life-systems/activity-economy.mjs";
test("activity rewards reject unsafe or negative XP",()=>{assert.throws(()=>rewardActivity({xp:Number.MAX_SAFE_INTEGER,coins:0},"play",1),RangeError);assert.throws(()=>rewardActivity({xp:-1,coins:0},"play",1),TypeError);});
test("activity rewards reject out-of-contract coin balances",()=>{assert.throws(()=>rewardActivity({xp:0,coins:1_000_000},"play",1),TypeError);assert.throws(()=>rewardActivity({xp:0,coins:-1},"play",1),TypeError);});
test("activity reward timestamp is a safe non-negative integer",()=>{assert.throws(()=>rewardActivity({xp:0,coins:0},"play",-1),TypeError);assert.throws(()=>rewardActivity({xp:0,coins:0},"play",NaN),TypeError);});
test("spending validates costs and preserves wallet bounds",()=>{assert.equal(spendCoins({xp:2,coins:10},4).coins,6);assert.throws(()=>spendCoins({xp:2,coins:10},-1),TypeError);assert.throws(()=>spendCoins({xp:2,coins:10},11),/insufficient coins/);});
test("explicit null or undefined balances are rejected rather than treated as missing",()=>{assert.throws(()=>rewardActivity({xp:null,coins:0},"play",1),TypeError);assert.throws(()=>rewardActivity({xp:0,coins:undefined},"play",1),TypeError);});
