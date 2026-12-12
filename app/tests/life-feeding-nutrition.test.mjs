import test from "node:test";import assert from "node:assert/strict";import {applyMeal,mealSuggestion} from "../src/life-systems/feeding-nutrition.mjs";test("meal restores needs and enforces cooldown",()=>{assert.equal(applyMeal({hunger:10,fun:20},"meal",null,1000).needs.hunger,45);assert.throws(()=>applyMeal({hunger:1,fun:1},"meal",1000,2000));});test("meal suggestions reflect hunger",()=>assert.equal(mealSuggestion(10),"meal"));

test("meal actions reject safe integers outside the supported Date timestamp range", () => {
  assert.throws(() => applyMeal({ hunger: 10, fun: 10 }, "snack", null, Number.MAX_SAFE_INTEGER), TypeError);
  assert.throws(() => applyMeal({ hunger: 10, fun: 10 }, "snack", Number.MAX_SAFE_INTEGER, Date.now()), /previous meal timestamp/);
});

test("meal actions continue to accept valid epoch timestamp boundaries", () => {
  const start = applyMeal({ hunger: 10, fun: 10 }, "snack", null, 0);
  assert.equal(start.lastMealAt, 0);
  assert.throws(() => applyMeal({ hunger: 10, fun: 10 }, "snack", 0, 1), /cooldown active/);
});
