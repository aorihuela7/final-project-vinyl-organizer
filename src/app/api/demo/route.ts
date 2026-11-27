import { connection } from "next/server";
import { cacheLife } from "next/cache";
import { DEMO } from "@/lib/config";
import { getCollectionPage } from "@/lib/discogs/client";
import { mapCollectionItem, type RecordInput } from "@/lib/discogs/map";
import { cacheWarmth, cachedRouteLimit, clientKey } from "@/lib/rate-limit";

/** The demo is fetched from Discogs at most once an hour per server instance. */
const REVALIDATE_S = 3600;
const warmth = cacheWarmth(REVALIDATE_S * 1000);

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
  // Cached answers are cheap, so a room sharing one IP can all start the demo; fetching it from Discogs again is limited.
  const limit = cachedRouteLimit(`demo:${clientKey(null, request)}`, warmth.isWarm("demo"), { all: 120, misses: 20 });
  if (!limit.ok) return Response.json({ code: "too_many", retryAfterMs: limit.retryAfterMs }, { status: 429 });
  try {
    return Response.json(await getDemoRecords());
  } catch (err) {
    console.error("[demo]", err);
    // Discogs busy or down: the browser tries again after a moment.
    return Response.json({ code: "discogs_down", retryAfterMs: 5000 }, { status: 502 });
  }
}
