import test from "node:test";
import assert from "node:assert/strict";
import { validateMotionClip, chooseMotionClip } from "../src/life-systems/motion-clip-contract.mjs";
const clip={id:"fox.wave",trigger:"greeting",durationMs:900,frameCount:18,reducedMotionFallback:"still"};
test("valid clip selects its own ID when motion is allowed",()=>assert.equal(chooseMotionClip(clip),"fox.wave"));
test("reduced motion always selects a still frame",()=>assert.equal(chooseMotionClip(clip,{reducedMotion:true}),"still"));
test("unsafe durations and missing fallbacks are rejected",()=>{assert.equal(validateMotionClip({...clip,durationMs:0}).valid,false);assert.equal(validateMotionClip({...clip,reducedMotionFallback:"none"}).valid,false);});
