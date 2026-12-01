import { auth } from "@clerk/nextjs/server";
import { DiscogsError, searchReleases } from "@/lib/discogs/client";
import { mapSearchResult } from "@/lib/discogs/map";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { searchQuerySchema } from "@/lib/validation";

/**
 * Discogs database search for "Add a new record". Rate-limited per user (or per IP without an account).
 * Answers { results, fetchedAt }: when it asked Discogs, by the server's clock. A record added from a search
 * result (when its release couldn't be fetched) is stored with that time, never with the device's, which may be off.
 */
export async function GET(request: Request) {
  const { userId } = await auth();
  const parsed = searchQuerySchema.safeParse({ q: new URL(request.url).searchParams.get("q") ?? "" });
  if (!parsed.success) return Response.json({ code: "invalid" }, { status: 400 });

  const limit = rateLimit(`search:${clientKey(userId, request)}`, userId ? 30 : 15, 60_000);
  if (!limit.ok) {
    return Response.json(
      { code: "too_many", retryAfterMs: limit.retryAfterMs },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  try {
    // Taken before asking: what Discogs answers is at least this fresh.
    const fetchedAt = new Date().toISOString();
    const { data } = await searchReleases(parsed.data.q);
    const results = data.results.filter((r) => !r.type || r.type === "release").map((r) => ({ ...mapSearchResult(r) }));
    return Response.json({ results, fetchedAt });
  } catch (err) {
    if (err instanceof DiscogsError && err.status === 429) return Response.json({ code: "discogs_busy", retryAfterMs: err.retryAfterMs }, { status: 503 });
    return Response.json({ code: "discogs_down" }, { status: 502 });
  }
}
