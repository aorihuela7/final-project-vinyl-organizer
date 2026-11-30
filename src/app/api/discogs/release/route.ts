import { connection } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { discogsFailure, getRelease } from "@/lib/discogs/client";
import { mapRelease } from "@/lib/discogs/map";
import { getCachedRelease } from "@/lib/discogs/release-cache";
import { freshEnoughToStore } from "@/lib/freshness";
import { clientKey, rateLimit } from "@/lib/rate-limit";

const idSchema = z.coerce.number().int().positive().max(1e10);

/**
 * One release from Discogs, with full artist, format, and cover data, before
 * adding it. Answers { record, fetchedAt }: when Discogs sent that copy, which
 * the record is stored with, so it's never stamped newer than its data.
 */
export async function GET(request: Request) {
  await connection();
  const { userId } = await auth();
  const parsed = idSchema.safeParse(new URL(request.url).searchParams.get("id"));
  if (!parsed.success) return Response.json({ code: "invalid" }, { status: 400 });

  const limit = rateLimit(`release:${clientKey(userId, request)}`, userId ? 30 : 15, 60_000);
  if (!limit.ok) return Response.json({ code: "too_many", retryAfterMs: limit.retryAfterMs }, { status: 429 });

  try {
    // The release the record card's tracklist will come from, so the card of a record just added doesn't ask Discogs again.
    const cached = await getCachedRelease(parsed.data);
    // This copy may be stored: one cached hours ago for someone's card (fine to show) is fetched again, so the record is as fresh as it says.
    if (freshEnoughToStore(cached.fetchedAt)) return Response.json({ record: cached.record, fetchedAt: cached.fetchedAt });
    const fetchedAt = new Date().toISOString();
    return Response.json({ record: mapRelease((await getRelease(parsed.data)).data), fetchedAt });
  } catch (err) {
    // Thrown inside the server cache, it arrives without its class: its digest says what Discogs answered.
    const failure = discogsFailure(err);
    if (failure?.status === 404) return Response.json({ code: "release_not_found" }, { status: 404 });
    if (failure?.status === 429) return Response.json({ code: "discogs_busy", retryAfterMs: failure.retryAfterMs }, { status: 503 });
    return Response.json({ code: "discogs_down" }, { status: 502 });
  }
}
