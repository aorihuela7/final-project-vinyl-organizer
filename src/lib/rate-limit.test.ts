import { describe, expect, it } from "vitest";
import { cacheWarmth, cachedRouteLimit, clientKey, fillBreaker, ipKey, rateLimit } from "./rate-limit";

describe("rateLimit", () => {
  it("allows up to the limit in the window, then refuses", () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    const fourth = rateLimit(key, 3, 60_000);
    expect(fourth.ok).toBe(false);
    expect(fourth.retryAfterMs).toBeGreaterThan(0);
  });

  it("keys by user when signed in and by IP otherwise", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } });
    expect(clientKey("user_1", req)).toBe("user:user_1");
    expect(clientKey(null, req)).toBe("ip:1.2.3.4");
  });

  it("counts IPv6 visitors by their /64 network, so rotating addresses doesn't help", () => {
    const a = new Request("http://x", { headers: { "x-forwarded-for": "2001:db8:abcd:12:1111:2222:3333:4444" } });
    const b = new Request("http://x", { headers: { "x-forwarded-for": "2001:0db8:abcd:0012::9" } });
    const other = new Request("http://x", { headers: { "x-forwarded-for": "2001:db8:abcd:13::1" } });
    expect(clientKey(null, a)).toBe("ip:2001:db8:abcd:12::/64");
    expect(clientKey(null, b)).toBe(clientKey(null, a));
    expect(clientKey(null, other)).not.toBe(clientKey(null, a));
  });

  it("reads compressed, bracketed, zoned, and IPv4-mapped addresses", () => {
    expect(ipKey("::1")).toBe("0:0:0:0::/64");
    expect(ipKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(ipKey("[2001:db8::1]")).toBe("2001:db8:0:0::/64");
    expect(ipKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(ipKey("203.0.113.7")).toBe("203.0.113.7");
  });
});

describe("routes answered from the server cache", () => {
  it("know a value is cached once a miss has fetched it, until it's due again", () => {
    const warmth = cacheWarmth(60_000);
    expect(warmth.isWarm("demo", 1_000)).toBe(false);
    warmth.mark("demo", 1_000);
    expect(warmth.isWarm("demo", 30_000)).toBe(true);
    expect(warmth.isWarm("demo", 61_000)).toBe(false);
    expect(warmth.isWarm("other", 30_000)).toBe(false);
  });

  it("forget the oldest marks past the cap", () => {
    const warmth = cacheWarmth(60_000, 2);
    warmth.mark("a", 1);
    warmth.mark("b", 2);
    warmth.mark("a", 3);
    warmth.mark("c", 4);
    expect([warmth.isWarm("a", 5), warmth.isWarm("b", 5), warmth.isWarm("c", 5)]).toEqual([true, false, true]);
  });

  it("let a whole room on one IP start the demo while it's cached", () => {
    const key = `room-${Math.random()}`;
    for (let i = 0; i < 100; i++) {
      const limit = cachedRouteLimit(key, true, { all: 120, misses: 20 });
      expect(limit.ok).toBe(true);
      // Answered from the cache.
      limit.settle(false);
    }
  });

  it("tell a request the cache answered from one that reached Discogs", () => {
    const warmth = cacheWarmth(60_000);
    warmth.mark("release:1", 1_000);
    // Started at 5 s: the mark is older, so the cache answered it.
    expect(warmth.markedSince("release:1", 5_000)).toBe(false);
    // The cache had dropped it: fetched again while the request waited.
    warmth.mark("release:1", 5_200);
    expect(warmth.markedSince("release:1", 5_000)).toBe(true);
    expect(warmth.markedSince("release:2", 0)).toBe(false);
  });

  it("count a warm request that reached Discogs as a miss, so going round values the cache keeps dropping hits the strict limit", () => {
    const key = `evicted-${Math.random()}`;
    const limits = { all: 300, misses: 15 };
    let passed = 0;
    for (let i = 0; i < 300; i++) {
      const limit = cachedRouteLimit(key, true, limits);
      if (!limit.ok) continue;
      passed++;
      limit.settle(true);
    }
    // Before: all 300 counted only toward the generous limit, each one a request to Discogs.
    expect(passed).toBe(15);
    expect(cachedRouteLimit(key, false, limits).ok).toBe(false);
  });

  it("hold a burst of warm requests in the air to the strict limit, before any answer is in", () => {
    const key = `burst-${Math.random()}`;
    const limits = { all: 300, misses: 15 };
    const inAir = Array.from({ length: 100 }, () => cachedRouteLimit(key, true, limits));
    // 15 possible misses, then 15 more through the strict limit, and no more.
    expect(inAir.filter((l) => l.ok)).toHaveLength(30);
    // Once they turn out to be cached answers, the room is back.
    for (const l of inAir) l.settle(false);
    expect(cachedRouteLimit(key, true, limits).ok).toBe(true);
  });

  it("keep cached answers for a visitor whose strict limit is used up", () => {
    const key = `busy-room-${Math.random()}`;
    const limits = { all: 300, misses: 15 };
    for (let i = 0; i < 15; i++) cachedRouteLimit(key, false, limits);
    expect(cachedRouteLimit(key, false, limits).ok).toBe(false);
    for (let i = 0; i < 50; i++) {
      const limit = cachedRouteLimit(key, true, limits);
      expect(limit.ok).toBe(true);
      limit.settle(false);
    }
  });

  it("keep the strict limit for requests that may reach Discogs", () => {
    const key = `cold-${Math.random()}`;
    for (let i = 0; i < 20; i++) expect(cachedRouteLimit(key, false, { all: 120, misses: 20 }).ok).toBe(true);
    const refused = cachedRouteLimit(key, false, { all: 120, misses: 20 });
    expect(refused.ok).toBe(false);
    expect(refused.retryAfterMs).toBeGreaterThan(0);
    // Cached answers still go through.
    expect(cachedRouteLimit(key, true, { all: 120, misses: 20 }).ok).toBe(true);
  });

  it("still cap cached answers per visitor", () => {
    const key = `flood-${Math.random()}`;
    for (let i = 0; i < 5; i++) cachedRouteLimit(key, true, { all: 5, misses: 2 });
    expect(cachedRouteLimit(key, true, { all: 5, misses: 2 }).ok).toBe(false);
  });
});

describe("fillBreaker", () => {
  it("waits 5, 10, 20 seconds and so on after failed refills, up to 2 minutes, and starts over once one works", () => {
    const breaker = fillBreaker();
    expect(breaker.waitMs(0)).toBe(0);
    const waits = [];
    let now = 0;
    for (let i = 0; i < 7; i++) {
      breaker.failed(now);
      waits.push(breaker.waitMs(now));
      now += breaker.waitMs(now);
    }
    expect(waits).toEqual([5000, 10_000, 20_000, 40_000, 80_000, 120_000, 120_000]);
    expect(breaker.waitMs(now - 1000)).toBe(1000);
    breaker.succeeded();
    expect(breaker.waitMs(now)).toBe(0);
    breaker.failed(now);
    expect(breaker.waitMs(now)).toBe(5000);
  });
});
