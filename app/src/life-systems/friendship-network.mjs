const MAX_FRIENDS = 100;
function isFriendRecord(friend) {
  return friend !== null && typeof friend === "object" && !Array.isArray(friend)
    && typeof friend.id === "string" && friend.id.length > 0
    && friend.id === friend.id.trim() && friend.id.length <= 128
    && (friend.name === undefined || (typeof friend.name === "string" && friend.name.length <= 80))
    && Number.isFinite(friend.affinity) && friend.affinity >= 0 && friend.affinity <= 100;
}
export function updateFriendship(friends, peer, delta = 5) {
  if (!Array.isArray(friends) || friends.length > MAX_FRIENDS || friends.some((friend) => !isFriendRecord(friend))
    || !peer || typeof peer !== "object" || Array.isArray(peer)
    || typeof peer.id !== "string" || !peer.id.trim() || peer.id !== peer.id.trim() || peer.id.length > 128
    || (peer.name !== undefined && typeof peer.name !== "string") || !Number.isFinite(delta)) {
    throw new TypeError("invalid friendship");
  }
  const map = new Map();
  for (const friend of friends) {
    if (map.has(friend.id)) throw new TypeError("duplicate friend identity");
    map.set(friend.id, { ...friend });
  }
  if (!map.has(peer.id)) {
    if (map.size >= MAX_FRIENDS) throw new Error("friend network is full");
    const name = (peer.name ?? "Companion").trim().slice(0, 80) || "Companion";
    map.set(peer.id, { id: peer.id, name, affinity: 0 });
  }
  const item = map.get(peer.id);
  item.affinity = Math.max(0, Math.min(100, item.affinity + delta));
  return [...map.values()].sort((left, right) => right.affinity - left.affinity || left.id.localeCompare(right.id));
}
export function friendshipTier(score) {
  if (!Number.isFinite(score) || score < 0 || score > 100) throw new TypeError("invalid affinity");
  return score >= 80 ? "best-friend" : score >= 50 ? "friend" : score >= 15 ? "familiar" : "new";
}
