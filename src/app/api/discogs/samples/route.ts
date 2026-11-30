import { connection } from "next/server";
import { cacheLife } from "next/cache";
import { SAMPLE_COLLECTIONS, type SampleCollection } from "@/lib/config";
import { DiscogsError, getCollectionCount } from "@/lib/discogs/client";
import { cacheWarmth, cachedRouteLimit, clientKey } from "@/lib/rate-limit";

export type SampleCount = { username: SampleCollection; count: number };

/** The counts are fetched from Discogs at most once an hour per server instance. */
const REVALIDATE_S = 3600;
const warmth = cacheWarmth(REVALIDATE_S * 1000);

/**
 * How many records each sample collection has, for the list under the username
 * field. Cached on the server for at most two hours (five Discogs requests per
 * refresh), well inside the 6-hour rule. A collection that is no longer public,
 * or no longer exists, is left out.
 */
async function getSampleCounts(): Promise<SampleCount[]> {
  "use cache";
  cacheLife({ stale: 300, revalidate: REVALIDATE_S, expire: 7200 });

  const counts = await Promise.all(
    SAMPLE_COLLECTIONS.map(async (username): Promise<SampleCount | null> => {
      try {
        return { username, count: await getCollectionCount(username) };
      } catch (err) {
        if (err instanceof DiscogsError && (err.status === 403 || err.status === 404 || err.status === 401)) return null;
        // Anything else (Discogs busy or down) isn't cached: the next request tries again.
        throw err;
      }
    }),
  );
  // Only a cache miss gets here: until the next revalidation, requests are answered from the cache.
  warmth.mark("samples");
  return counts.filter((c): c is SampleCount => c !== null);
}

export async function GET(request: Request) {
  await connection();
  const startedAt = Date.now();
  const limit = cachedRouteLimit(`samples:${clientKey(null, request)}`, warmth.isWarm("samples"), { all: 120, misses: 20 });
  if (!limit.ok) return Response.json({ code: "too_many", retryAfterMs: limit.retryAfterMs }, { status: 429 });
  try {
    const samples = await getSampleCounts();
    // Fetched from Discogs for this request (the cache had dropped it): a miss, even if it looked warm.
    limit.settle(warmth.markedSince("samples", startedAt));
    return Response.json({ samples });
  } catch {
    limit.settle(true);
    return Response.json({ code: "discogs_down" }, { status: 502 });
  }
}
