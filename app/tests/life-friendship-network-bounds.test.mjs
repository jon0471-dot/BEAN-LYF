import test from "node:test";
import assert from "node:assert/strict";
import { updateFriendship, friendshipTier } from "../src/life-systems/friendship-network.mjs";
test("friendship rejects non-canonical or oversized peer identities", () => {
  assert.throws(() => updateFriendship([], { id: " peer " }), TypeError);
  assert.throws(() => updateFriendship([], { id: "x".repeat(129) }), TypeError);
  assert.throws(() => updateFriendship([], { id: "peer", name: 42 }), TypeError);
});
test("friendship rejects persisted IDs with surrounding whitespace", () => {
  assert.throws(() => updateFriendship([{ id: " peer ", affinity: 5 }], { id: "other" }), TypeError);
});
test("friendship refuses a 101st entry without discarding previous friends", () => {
  const friends = Array.from({ length: 100 }, (_, index) => ({ id: `friend-${index}`, name: `Friend ${index}`, affinity: 1 }));
  assert.throws(() => updateFriendship(friends, { id: "new-friend", name: "New" }), /network is full/);
  assert.equal(friends.length, 100);
});
test("existing friend updates work at capacity", () => {
  const friends = Array.from({ length: 100 }, (_, index) => ({ id: `friend-${index}`, affinity: 1 }));
  const next = updateFriendship(friends, { id: "friend-0" }, 5);
  assert.equal(next.length, 100);
  assert.equal(next.find((item) => item.id === "friend-0").affinity, 6);
  assert.equal(friendshipTier(80), "best-friend");
});
