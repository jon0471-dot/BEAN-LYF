const MEALS = Object.freeze({
  snack: { hunger: 12, fun: 2 },
  meal: { hunger: 35, fun: 1 },
  treat: { hunger: 5, fun: 12 },
});
const MEAL_COOLDOWN_MS = 600000;

function validNeed(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

function validTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0
    && Number.isFinite(new Date(value).getTime());
}

export function applyMeal(needs, meal, lastMealAt, now = Date.now()) {
  if (!Object.hasOwn(MEALS, meal) || !needs || typeof needs !== "object" || Array.isArray(needs)
    || !Object.hasOwn(needs, "hunger") || !Object.hasOwn(needs, "fun")
    || !validNeed(needs.hunger) || !validNeed(needs.fun)
    || !validTimestamp(now)) {
    throw new TypeError("invalid meal");
  }

  if (lastMealAt !== null && lastMealAt !== undefined) {
    if (!validTimestamp(lastMealAt)) {
      throw new TypeError("invalid previous meal timestamp");
    }
    if (now - lastMealAt < MEAL_COOLDOWN_MS) {
      throw new Error("meal cooldown active");
    }
  }

  const values = MEALS[meal];
  return Object.freeze({
    needs: {
      ...needs,
      hunger: Math.min(100, needs.hunger + values.hunger),
      fun: Math.min(100, needs.fun + values.fun),
    },
    lastMealAt: now,
    meal,
  });
}

export function mealSuggestion(hunger) {
  if (!validNeed(hunger)) {
    throw new TypeError("hunger must be between 0 and 100");
  }
  return hunger < 20 ? "meal" : hunger < 55 ? "snack" : "no-meal-needed";
}
