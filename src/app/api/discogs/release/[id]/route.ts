import { connection } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { discogsFailure } from "@/lib/discogs/client";
import { getCachedRelease, releaseWarmth } from "@/lib/discogs/release-cache";
import { cachedRouteLimit, clientKey } from "@/lib/rate-limit";

const idSchema = z.coerce.number().int().positive().max(1e10);

/**
 * GET /api/discogs/release/{id}: a release's tracklist, fetched on demand and
 * never stored in the database. It comes from the release cached on the server
 * for at most six hours (shared with "Add a new record", so a record just added
 * doesn't ask Discogs again for its card). Works without an account (the demo).
 * Answers { tracklist, fetchedAt }: when Discogs sent it, so the browser keeps
 * it only until six hours after that (src/lib/discogs/tracklist-cache.ts).
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  await connection();
  const { userId } = await auth();
  const parsed = idSchema.safeParse((await ctx.params).id);
  if (!parsed.success) return Response.json({ code: "invalid" }, { status: 400 });

  // Cached tracklists are cheap; the ones that reach Discogs keep the strict limit.
  const key = String(parsed.data);
  const startedAt = Date.now();
  const limit = cachedRouteLimit(`tracklist:${clientKey(userId, request)}`, releaseWarmth.isWarm(key), { all: 300, misses: userId ? 30 : 15 });
  if (!limit.ok) return Response.json({ code: "too_many", retryAfterMs: limit.retryAfterMs }, { status: 429 });

  try {
    const { tracklist, fetchedAt } = await getCachedRelease(parsed.data);
    // Fetched from Discogs for this request (the cache had dropped it, or never had it): a miss, even if it looked warm.
    limit.settle(releaseWarmth.markedSince(key, startedAt));
    return Response.json({ tracklist, fetchedAt });
  } catch (err) {
    // Errors aren't cached: this one came from asking Discogs.
    limit.settle(true);
    // Thrown inside the server cache, it arrives without its class: its digest says what Discogs answered.
    const failure = discogsFailure(err);
    if (failure?.status === 404) return Response.json({ code: "release_not_found" }, { status: 404 });
    if (failure?.status === 429) return Response.json({ code: "discogs_busy", retryAfterMs: failure.retryAfterMs }, { status: 503 });
    return Response.json({ code: "discogs_down" }, { status: 502 });
  }
}
