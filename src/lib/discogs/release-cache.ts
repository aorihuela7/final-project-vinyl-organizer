/**
 * One release from Discogs, cached on the server and shared by the two routes
 * that need it: "Add a new record" (the record's data) and the record card
 * (its tracklist). Adding a record and then opening its card asks Discogs
 * once, on the app's single token, instead of twice in a few seconds.
 */
import { cacheLife } from "next/cache";
import { cacheWarmth } from "@/lib/rate-limit";
import { getRelease } from "./client";
import { mapRelease, type RecordInput } from "./map";
import { parseTracklist, type TracklistSection } from "./tracklist";

/** A release is fetched from Discogs at most once an hour per release and server instance. */
const REVALIDATE_S = 3600;

/** Which releases this server instance fetched lately (requests for them count against the generous limit while the cache answers them). */
export const releaseWarmth = cacheWarmth(REVALIDATE_S * 1000);

export type CachedRelease = {
  record: RecordInput;
  tracklist: TracklistSection[];
  /** When it was fetched from Discogs. */
  fetchedAt: string;
};

/**
 * Kept in the server's cache for at most six hours, as the Discogs terms
 * require (data no older than six hours); errors aren't cached. Nothing here
 * is written to the database: the tracklist never is, and the record only
 * when the user adds it (with a copy fresh enough to store, see the route).
 */
export async function getCachedRelease(id: number): Promise<CachedRelease> {
  "use cache";
  cacheLife({ stale: 300, revalidate: REVALIDATE_S, expire: 6 * 3600 });
  const { data } = await getRelease(id);
  // Only a cache miss gets here: until the next revalidation this release is answered from the cache, unless the
  // cache drops it to make room (the route then sees this mark is newer than its request: a miss, see markedSince).
  releaseWarmth.mark(String(id));
  return { record: mapRelease(data), tracklist: parseTracklist(data.tracklist), fetchedAt: new Date().toISOString() };
}
