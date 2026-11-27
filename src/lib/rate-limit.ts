/**
 * A small in-memory sliding-window limiter for the routes that call Discogs.
 * It's per server instance (good enough for a class project on free tiers);
 * Discogs' own X-Discogs-Ratelimit-Remaining is the global safety net.
 */
const windows = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterMs: number } {
  const now = Date.now();
  const hits = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    windows.set(key, hits);
    return { ok: false, retryAfterMs: windowMs - (now - hits[0]!) };
  }
  hits.push(now);
  windows.set(key, hits);
  if (windows.size > 5000) {
    for (const [k, v] of windows) if (v.every((t) => now - t >= windowMs)) windows.delete(k);
  }
  return { ok: true, retryAfterMs: 0 };
}

/**
 * When this server instance last fetched each cached value from Discogs. A
 * "use cache" function's body runs only on a cache miss, so it marks its key
 * there; a key marked less than `freshMs` ago is answered from the cache,
 * which (in memory, per instance, like this map) holds it at least that long.
 */
export function cacheWarmth(freshMs: number, max = 5000) {
  const marks = new Map<string, number>();
  return {
    mark(key: string, now = Date.now()) {
      marks.delete(key);
      marks.set(key, now);
      // Oldest first: past the cap, forget the one marked longest ago.
      if (marks.size > max) marks.delete(marks.keys().next().value!);
    },
    isWarm(key: string, now = Date.now()) {
      const at = marks.get(key);
      return at !== undefined && now - at < freshMs;
    },
  };
}

/**
 * Limits for a route answered from the server cache (the demo, tracklists,
 * sample counts). Every request counts toward `all`, a generous limit: a cache
 * hit never reaches Discogs, and at a fair a whole room shares one IP. Only a
 * request that may reach Discogs (its value isn't warm) also counts toward the
 * strict `misses`, which protects the app's single Discogs token.
 */
export function cachedRouteLimit(key: string, warm: boolean, limits: { all: number; misses: number }, windowMs = 60_000): { ok: boolean; retryAfterMs: number } {
  const all = rateLimit(`${key}:all`, limits.all, windowMs);
  if (!all.ok || warm) return all;
  return rateLimit(`${key}:miss`, limits.misses, windowMs);
}

/**
 * The key a client is limited by. IPv6 addresses count by their /64 network:
 * one connection usually gets a whole /64, so counting single addresses would
 * let one visitor rotate through billions of them.
 */
export function ipKey(ip: string): string {
  const address = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!address.includes(":")) return address;
  const last = address.slice(address.lastIndexOf(":") + 1);
  if (last.includes(".")) return last; // IPv4-mapped (::ffff:1.2.3.4)
  const [head, tail] = address.includes("::") ? address.split("::") : [address, undefined];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(":")}::/64`;
}

/** The signed-in user id, or the client's network for visitors without an account. */
export function clientKey(userId: string | null, request: Request): string {
  if (userId) return `user:${userId}`;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip");
  return `ip:${ip ? ipKey(ip) : "unknown"}`;
}

/**
 * Holds back refills of a cached value after they fail (the demo while Discogs
 * is busy or down): after each failure in a row the next refill waits twice
 * as long, 5, 10, 20 seconds and so on, up to 2 minutes, whoever asks; one
 * that works starts over. Meanwhile requests are answered at once with the
 * time left, without reaching Discogs. Per server instance, like the cache.
 */
export function fillBreaker(firstMs = 5000, maxMs = 120_000) {
  let failures = 0;
  let until = 0;
  return {
    /** How long until the next refill may run (0: now). */
    waitMs(now = Date.now()) {
      return Math.max(0, until - now);
    },
    failed(now = Date.now()) {
      failures++;
      until = now + Math.min(maxMs, firstMs * 2 ** (failures - 1));
    },
    succeeded() {
      failures = 0;
      until = 0;
    },
  };
}
