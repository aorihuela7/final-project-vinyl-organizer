/**
 * A background sync updates the collection the account has, as the database
 * says now. Never one a tab kept in memory: another tab or device may have
 * replaced it since, and an import of the old one would replace the new one
 * (finishPages deletes what the job didn't see, records added by hand and
 * shelves included). Shared by the browser and the server.
 */
import { FRESHNESS_MS } from "@/lib/config";
import { isStale } from "@/lib/freshness";
import { replacesCollection } from "./replace";

/**
 * How long after it started an import left running (its tab closed mid-import,
 * or the connection dropped) is picked up again: five hours. Its first pages
 * were read when it started, so the collection counts as synced then (see
 * stampSynced); one picked up later would end already old, or nearly. Older
 * than that, it's retired and a new one reads the collection from page 1.
 */
export const RESUME_MAX_AGE_MS = FRESHNESS_MS - 60 * 60 * 1000;

/** An import that may be picked up where it stopped: it started less than five hours before `now`. */
export function resumable(job: { created_at: string }, now = Date.now()): boolean {
  const started = Date.parse(job.created_at);
  return Number.isFinite(started) && now - started <= RESUME_MAX_AGE_MS;
}

/** What /api/import/start is asked for. */
export type StartInput = { source: "discogs"; username: string } | { source: "demo" };

type CollectionLike = { id?: string; source: string; discogs_username: string | null; last_synced_at?: string | null };
type JobLike = { source: string; discogs_username: string };

/** The import that syncs a collection: the demo, or its Discogs username. */
export function syncInput(collection: Pick<CollectionLike, "source" | "discogs_username">): StartInput {
  return collection.source === "demo" || !collection.discogs_username ? { source: "demo" } : { source: "discogs", username: collection.discogs_username };
}

/** The same collection: the same row, from the same source and username (in any case). */
export function sameCollection(a: CollectionLike | null | undefined, b: CollectionLike | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.id === b.id && !replacesCollection(a, { source: b.source, discogs_username: b.discogs_username ?? "" });
}

export type SyncPlan = {
  /** The account isn't what's on screen (another collection, or this one synced since): show it as it is now. */
  reload: boolean;
  /** What to sync from Discogs, or null: nothing to sync, or not now. */
  input: StartInput | null;
};

/**
 * What a background sync does, from the account as it is now and the
 * collection on screen: show the account first when they differ, then update
 * its collection when it's more than six hours old (`force`: "Update now",
 * whatever its age), unless another collection is being imported into the
 * account at this moment (a replacement started elsewhere: it decides).
 */
export function planSync(
  account: { collection: CollectionLike | null; activeJob: JobLike | null },
  shown: CollectionLike | null,
  options: { force: boolean; now?: number },
): SyncPlan {
  const { collection, activeJob } = account;
  const reload = !sameCollection(collection, shown) || (collection?.last_synced_at ?? null) !== (shown?.last_synced_at ?? null);
  if (!collection) return { reload, input: null };
  if (activeJob && replacesCollection(collection, activeJob)) return { reload, input: null };
  if (!options.force && !isStale(collection.last_synced_at, options.now)) return { reload, input: null };
  return { reload, input: syncInput(collection) };
}
