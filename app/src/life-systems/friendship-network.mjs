function isFriendRecord(friend) {
  return friend !== null && typeof friend === "object" && !Array.isArray(friend)
    && typeof friend.id === "string" && friend.id.trim().length > 0
    && Number.isFinite(friend.affinity) && friend.affinity >= 0 && friend.affinity <= 100;
}

export function updateFriendship(friends, peer, delta = 5) {
  if (!Array.isArray(friends) || friends.some((friend) => !isFriendRecord(friend))
    || typeof peer?.id !== "string" || !peer.id.trim()
    || !Number.isFinite(delta) || delta < -100 || delta > 100) {
    throw new TypeError("invalid friendship");
  }
  const map = new Map();
  for (const friend of friends) {
    if (map.has(friend.id)) throw new TypeError("duplicate friend identity");
    map.set(friend.id, { ...friend });
  }
  if (!map.has(peer.id)) {
    map.set(peer.id, { id: peer.id, name: String(peer.name ?? "Companion").trim().slice(0, 80) || "Companion", affinity: 0 });
  }
  const item = map.get(peer.id);
  item.affinity = Math.max(0, Math.min(100, item.affinity + delta));
  return [...map.values()].sort((left, right) => right.affinity - left.affinity || left.id.localeCompare(right.id));
}

export function friendshipTier(score) {
  if (!Number.isFinite(score) || score < 0 || score > 100) throw new TypeError("invalid affinity");
  return score >= 80 ? "best-friend" : score >= 50 ? "friend" : score >= 15 ? "familiar" : "new";
}
