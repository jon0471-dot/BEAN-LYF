const MAX_COINS = 999999;
const REWARDS = Object.freeze({
  play: { xp: 6, coins: 2 },
  train: { xp: 10, coins: 3 },
  groom: { xp: 4, coins: 1 },
  socialize: { xp: 8, coins: 2 },
  rest: { xp: 2, coins: 1 },
});

function walletValues(wallet) {
  if (!wallet || typeof wallet !== "object" || Array.isArray(wallet)) {
    throw new TypeError("invalid activity wallet");
  }

  if (Object.hasOwn(wallet, "xp")
    && (!Number.isSafeInteger(wallet.xp) || wallet.xp < 0)) {
    throw new TypeError("invalid activity XP balance");
  }
  if (Object.hasOwn(wallet, "coins")
    && (!Number.isSafeInteger(wallet.coins) || wallet.coins < 0 || wallet.coins > MAX_COINS)) {
    throw new TypeError("invalid activity coin balance");
  }

  const xp = Object.hasOwn(wallet, "xp") ? wallet.xp : 0;
  const coins = Object.hasOwn(wallet, "coins") ? wallet.coins : 0;
  if (!Number.isSafeInteger(xp) || xp < 0
    || !Number.isSafeInteger(coins) || coins < 0 || coins > MAX_COINS) {
    throw new TypeError("invalid activity wallet balances");
  }
  return { xp, coins };
}

export function rewardActivity(wallet, activity, completedAt = Date.now()) {
  if (!Object.hasOwn(REWARDS, activity)
    || !Number.isSafeInteger(completedAt) || completedAt < 0) {
    throw new TypeError("invalid activity reward");
  }

  const balance = walletValues(wallet);
  const reward = REWARDS[activity];
  const xp = balance.xp + reward.xp;
  if (!Number.isSafeInteger(xp)) {
    throw new RangeError("activity XP balance would overflow");
  }

  return Object.freeze({
    xp,
    coins: Math.min(MAX_COINS, balance.coins + reward.coins),
    lastRewardAt: completedAt,
    lastActivity: activity,
  });
}

export function spendCoins(wallet, cost) {
  if (!Number.isSafeInteger(cost) || cost < 0) {
    throw new TypeError("invalid coin cost");
  }

  const balance = walletValues(wallet);
  if (balance.coins < cost) {
    throw new Error("insufficient coins");
  }
  return { ...wallet, coins: balance.coins - cost };
}
