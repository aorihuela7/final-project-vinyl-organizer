import { connection } from "next/server";
import { cacheLife } from "next/cache";
import { DEMO } from "@/lib/config";
import { getCollectionPage } from "@/lib/discogs/client";
import { mapCollectionItem, type RecordInput } from "@/lib/discogs/map";
import { cacheWarmth, cachedRouteLimit, clientKey, fillBreaker } from "@/lib/rate-limit";

/** The demo is fetched from Discogs at most once an hour per server instance. */
const REVALIDATE_S = 3600;
const warmth = cacheWarmth(REVALIDATE_S * 1000);
// After a refill fails, the next one waits (5 s, 10 s, 20 s… up to 2 minutes), however many visitors ask meanwhile.
const breaker = fillBreaker();

/**
 * The demo collection for visitors without an account: the newest 1,000
 * records of a public Discogs collection. Cached on the server for at most two
 * hours so a busy demo doesn't drain the shared Discogs rate limit; the browser
 * refetches when its copy is older than six hours.
 */
async function getDemoRecords(): Promise<{ records: RecordInput[]; fetchedAt: string }> {
  "use cache";
  cacheLife({ stale: 300, revalidate: REVALIDATE_S, expire: 7200 });

  const records: RecordInput[] = [];
  for (let page = 1; page <= DEMO.maxPages; page++) {
    const { data } = await getCollectionPage(DEMO.username, page, DEMO.sort, DEMO.sortOrder);
    records.push(...data.releases.map(mapCollectionItem));
    if (page >= data.pagination.pages) break;
  }
  // Only a cache miss gets here: until the next revalidation, requests are answered from the cache.
  warmth.mark("demo");
  return { records, fetchedAt: new Date().toISOString() };
}

export async function GET(request: Request) {
  await connection();
  // The last refill failed a moment ago, so the cache has nothing: answered at once with the time left, without
  // asking Discogs again (each refill is up to ten pages) or counting against the visitor's limits.
  const wait = breaker.waitMs();
  if (wait > 0) return Response.json({ code: "discogs_down", retryAfterMs: wait }, { status: 502 });
  // Cached answers are cheap, so a room sharing one IP can all start the demo; fetching it from Discogs again is limited.
  const startedAt = Date.now();
  const limit = cachedRouteLimit(`demo:${clientKey(null, request)}`, warmth.isWarm("demo"), { all: 120, misses: 20 });
  if (!limit.ok) return Response.json({ code: "too_many", retryAfterMs: limit.retryAfterMs }, { status: 429 });
  try {
    const demo = await getDemoRecords();
    // Fetched from Discogs for this request (the cache had dropped it): a miss, even if it looked warm.
    limit.settle(warmth.markedSince("demo", startedAt));
    breaker.succeeded();
    return Response.json(demo);
  } catch (err) {
    limit.settle(true);
    console.error("[demo]", err);
    // Discogs busy or down: the browser tries again once the wait is over, which grows with each failure.
    breaker.failed();
    return Response.json({ code: "discogs_down", retryAfterMs: breaker.waitMs() }, { status: 502 });
  }
}
