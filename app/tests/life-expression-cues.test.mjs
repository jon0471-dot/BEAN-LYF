import test from "node:test";
import assert from "node:assert/strict";
import { resolveExpressionCue } from "../src/life-systems/expression-cues.mjs";
test("activity cues take precedence over general mood",()=>assert.equal(resolveExpressionCue({mood:"sad",activity:"greeting",energy:70}),"greeting-bright"));
test("low energy selects a rest-safe expression",()=>assert.equal(resolveExpressionCue({mood:"excited",activity:"playing",energy:10}),"rest-soft"));
test("invalid mood, activity and energy fail closed",()=>{assert.throws(()=>resolveExpressionCue({mood:"angry"}),/unsupported/);assert.throws(()=>resolveExpressionCue({energy:101}),/energy/);});
