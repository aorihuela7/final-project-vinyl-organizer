/**
 * A small in-memory sliding-window limiter for the routes that call Discogs.
 * It's per server instance (good enough for a class project on free tiers);
 * Discogs' own X-Discogs-Ratelimit-Remaining is the global safety net.
 */
const windows = new Map<string, number[]>();

/** Counts a hit at `now` for `key`, whatever the limit (see cachedRouteLimit). */
function record(key: string, windowMs: number, now: number) {
  const hits = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
  hits.push(now);
  windows.set(key, hits);
  if (windows.size > 5000) {
    for (const [k, v] of windows) if (v.every((t) => now - t >= windowMs)) windows.delete(k);
  }
}

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfterMs: number } {
  const hits = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    windows.set(key, hits);
    return { ok: false, retryAfterMs: windowMs - (now - hits[0]!) };
  }
  record(key, windowMs, now);
  return { ok: true, retryAfterMs: 0 };
}

/**
 * When this server instance last fetched each cached value from Discogs. A
 * "use cache" function's body runs only on a cache miss, so it marks its key
 * there. A key marked less than `freshMs` ago is warm: most likely answered
 * from the cache, but not surely, since that cache (in memory, per instance)
 * is capped in size and drops entries to make room whatever these marks say.
 * So once a route has its answer it asks whether the body ran for it
 * (markedSince), and a warm request that did counts as a miss (cachedRouteLimit).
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
    /** Fetched from Discogs at `since` or later: a request that started then was a miss, not an answer from the cache. */
    markedSince(key: string, since: number) {
      const at = marks.get(key);
      return at !== undefined && at >= since;
    },
  };
}

export type CachedRouteLimit = {
  ok: boolean;
  retryAfterMs: number;
  /** Once the answer is in: whether it reached Discogs (see cachedRouteLimit). Call it once, whatever happened. */
  settle: (missed: boolean) => void;
};

/**
 * Limits for a route answered from the server cache (the demo, tracklists,
 * sample counts). Every request counts toward `all`, a generous limit: a cache
 * hit never reaches Discogs, and at a fair a whole room shares one IP. A
 * request that may reach Discogs (its value isn't warm) also counts toward the
 * strict `misses`, which protects the app's single Discogs token.
 *
 * A warm value may still be gone from the cache, so a warm request counts as a
 * possible miss until `settle` says what happened: answered from the cache, it
 * stops counting; it reached Discogs, it keeps counting and is added to
 * `misses` too. Past `misses` warm requests in the air or missed within the
 * window, a visitor's next ones get the strict limit: a burst of them, or going
 * round values the cache keeps dropping, can't reach Discogs past it. A visitor
 * whose `misses` are used up still gets cached answers.
 */
export function cachedRouteLimit(key: string, warm: boolean, limits: { all: number; misses: number }, windowMs = 60_000): CachedRouteLimit {
  const done = () => {};
  const all = rateLimit(`${key}:all`, limits.all, windowMs);
  if (!all.ok) return { ...all, settle: done };
  if (warm) {
    const now = Date.now();
    const possible = rateLimit(`${key}:warm`, limits.misses, windowMs, now);
    if (possible.ok) {
      let settled = false;
      return {
        ...possible,
        settle(missed) {
          if (settled) return;
          settled = true;
          if (missed) return record(`${key}:miss`, windowMs, Date.now());
          // Answered from the cache: this request no longer counts as a possible miss.
          const hits = windows.get(`${key}:warm`);
          const at = hits?.indexOf(now) ?? -1;
          if (at >= 0) hits!.splice(at, 1);
        },
      };
    }
  }
  return { ...rateLimit(`${key}:miss`, limits.misses, windowMs), settle: done };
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
