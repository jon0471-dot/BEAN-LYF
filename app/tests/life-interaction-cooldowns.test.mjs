import test from "node:test";import assert from "node:assert/strict";
import {canAcceptInteraction,recordInteraction} from "../src/life-systems/interaction-cooldowns.mjs";
test("cooldown rejects rapid repeats without mutating input",()=>{const s={timestamps:[1000]};const r=recordInteraction(s,1500,{cooldownMs:1000});assert.equal(r.allowed,false);assert.deepEqual(s,{timestamps:[1000]});});
test("interaction history rolls forward within the hourly window",()=>{const r=recordInteraction({timestamps:[1]},3600001,{cooldownMs:0});assert.equal(r.allowed,true);assert.deepEqual(r.state.timestamps,[3600001]);});
test("malformed future timestamps are rejected",()=>assert.throws(()=>canAcceptInteraction({timestamps:[999]},100),/history/));
