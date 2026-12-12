import test from "node:test"; import assert from "node:assert/strict";
import { applyMeal, mealSuggestion } from "../src/life-systems/feeding-nutrition.mjs";
test("meal lookup rejects inherited property names",()=>{assert.throws(()=>applyMeal({hunger:10,fun:10},"constructor",null,1000),TypeError);assert.throws(()=>applyMeal({hunger:10,fun:10},"__proto__",null,1000),TypeError);});
test("meal actions reject invalid need-meter values",()=>{assert.throws(()=>applyMeal({hunger:101,fun:10},"meal",null,1000),TypeError);assert.throws(()=>applyMeal({hunger:10,fun:-1},"meal",null,1000),TypeError);assert.throws(()=>mealSuggestion(101),TypeError);});
test("meal cooldown timestamps must be safe non-negative integers",()=>{assert.throws(()=>applyMeal({hunger:10,fun:10},"meal",-1,1000),TypeError);assert.throws(()=>applyMeal({hunger:10,fun:10},"meal",null,NaN),TypeError);});
test("valid meals still apply bounded need increases",()=>{const result=applyMeal({hunger:90,fun:99},"treat",null,1000);assert.equal(result.needs.hunger,95);assert.equal(result.needs.fun,100);assert.equal(mealSuggestion(10),"meal");});
test("meal application requires own need-meter properties",()=>{const inherited=Object.create({hunger:10,fun:10});assert.throws(()=>applyMeal(inherited,"meal",null,1000),TypeError);});
