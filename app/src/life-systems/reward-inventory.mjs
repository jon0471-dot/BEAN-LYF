const MAX_INVENTORY_ITEMS = 500;

function validItem(item) {
  return item !== null && typeof item === "object" && !Array.isArray(item)
    && typeof item.id === "string" && item.id.trim().length > 0
    && item.id === item.id.trim() && item.id.length <= 128
    && Number.isSafeInteger(item.quantity) && item.quantity >= 0 && item.quantity <= 999;
}

function validateInventory(inventory) {
  if (!Array.isArray(inventory) || inventory.length > MAX_INVENTORY_ITEMS
    || inventory.some((item) => !validItem(item))) {
    throw new TypeError("invalid reward inventory");
  }
  const ids = new Set();
  for (const item of inventory) {
    if (ids.has(item.id)) throw new TypeError("duplicate reward inventory identity");
    ids.add(item.id);
  }
}

export function grantReward(inventory, itemId, quantity = 1) {
  validateInventory(inventory);
  if (typeof itemId !== "string" || !itemId.trim() || itemId !== itemId.trim() || itemId.length > 128
    || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
    throw new TypeError("invalid reward");
  }
  const map = new Map(inventory.map((item) => [item.id, { ...item }]));
  if (!map.has(itemId) && map.size >= MAX_INVENTORY_ITEMS) {
    throw new Error("reward inventory is full");
  }
  const item = map.get(itemId) ?? { id: itemId, quantity: 0 };
  item.quantity = Math.min(999, item.quantity + quantity);
  map.set(itemId, item);
  return [...map.values()];
}

export function equipReward(inventory, equipped, itemId, slot = "accessory") {
  validateInventory(inventory);
  if (!equipped || typeof equipped !== "object" || Array.isArray(equipped)
    || typeof itemId !== "string" || !itemId.trim()
    || !inventory.some((item) => item.id === itemId && item.quantity > 0)
    || typeof slot !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/i.test(slot)
    || ["constructor", "prototype"].includes(slot.toLowerCase())) {
    throw new Error("item is not available or equipment slot is invalid");
  }
  return { ...equipped, [slot]: itemId };
}
