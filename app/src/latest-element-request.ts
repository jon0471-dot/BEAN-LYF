/** Prevent stale asynchronous work from overwriting newer state on the same DOM element. */
export function createLatestElementRequestGuard<T extends object>() {
  const current = new WeakMap<T, symbol>();
  return {
    begin(target: T): symbol {
      const token = Symbol("latest-element-request");
      current.set(target, token);
      return token;
    },
    isCurrent(target: T, token: symbol): boolean {
      return current.get(target) === token;
    },
  };
}
