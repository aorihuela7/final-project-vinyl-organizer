/**
 * Import jobs: one page of 100 per step, upserted by discogs_instance_id.
 * The browser asks for the next step; if the tab closes, the job stays in the
 * database and resumes. When a full sync has read every page, records the job
 * didn't see are deleted (and lose their placement through the foreign key),
 * then the records added by hand are refreshed from Discogs, a few per step.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO, isZeroStart } from "@/lib/config";
import { REFRESH_AFTER_MS, isStale, syncStamp } from "@/lib/freshness";
import { DiscogsError, IMPORT_PACE, getCollectionPage, getRelease } from "@/lib/discogs/client";
import { unlessGoneTwice } from "@/lib/discogs/gone";
import { mapCollectionItem, mapRelease } from "@/lib/discogs/map";
import type { DiscogsCollectionItem, DiscogsCollectionPage } from "@/lib/discogs/types";
import { replacesCollection } from "./replace";
import { resumable } from "./sync";
import { storedJobSchema } from "@/lib/validation";
import { discogsErrorCode, type ApiErrorCode, type ImportErrorCode } from "@/lib/error-codes";

export type ImportJob = {
  id: string;
  user_id: string;
  collection_id: string;
  source: "discogs" | "demo";
  discogs_username: string;
  max_pages: number | null;
  sort: string;
  sort_order: "asc" | "desc";
  status: "queued" | "running" | "done" | "error";
  next_page: number;
  total_pages: number | null;
  items_total: number | null;
  items_done: number;
  attempts: number;
  /** An ImportErrorCode (older rows may hold English text): the browser picks the words. */
  last_error: ImportErrorCode | string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
};

/**
 * removed: records added by hand this step deleted because Discogs said twice their release is gone, so the
 * browser can tell the owner after the sync (no titles: the release page that would attribute them is gone).
 */
export type StepResult = { job: ImportJob; retryAfterMs?: number; removed?: number };

const MAX_ATTEMPTS = 5;
/** Records added by hand refreshed per step once the pages are read (each costs one Discogs request). */
const REFRESH_PER_STEP = 10;

/** A failure a route answers with `code` (the message is only for the logs). */
export class ImportError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: ApiErrorCode = status === 404 ? "not_found" : "server",
  ) {
    super(message);
  }
}

async function activeJob(supabase: SupabaseClient): Promise<ImportJob | null> {
  const { data, error } = await supabase
    .from("import_jobs")
    .select("*")
    .in("status", ["queued", "running"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new ImportError(error.message, 500);
  return (data as ImportJob | null) ?? null;
}

/** A sync that can't go on: the account's collection isn't the one it was asked for anymore. */
const collectionChanged = (why: string) => new ImportError(why, 409, "collection_changed");

/**
 * Starts an import, or returns the active one (one active job per user) when
 * it's for the same collection and started less than five hours ago (resumable).
 * `sync`: a background update of the collection the account has. It's refused
 * (409, collection_changed) when that's another collection now, or while
 * another collection is being imported, so a tab that kept an older
 * collection in memory can never turn its sync into a replacement.
 */
export async function startImport(
  supabase: SupabaseClient,
  userId: string,
  input: ({ source: "discogs"; username: string } | { source: "demo" }) & { sync?: boolean },
): Promise<ImportJob> {
  const username = input.source === "demo" ? DEMO.username : input.username;
  const wanted = { source: input.source, discogs_username: username };
  if (input.sync) {
    const { data: collection, error: collectionError } = await supabase.from("collections").select("source, discogs_username").maybeSingle();
    if (collectionError) throw new ImportError(collectionError.message, 500);
    if (!collection || replacesCollection(collection, wanted)) throw collectionChanged("The account's collection changed since this sync was asked for.");
  }

  const existing = await activeJob(supabase);
  if (existing) {
    const sameCollection = !replacesCollection(existing, wanted);
    if (sameCollection && resumable(existing)) return existing;
    // A replacement started elsewhere: a sync never retires it.
    if (!sameCollection && input.sync) throw collectionChanged("Another collection is being imported.");
    // A different collection was asked for, or the same one by a job left running for hours (its first pages are
    // old by now, and the collection would count as synced when it started): retire the active job and start a new one.
    const { error: retireError } = await supabase
      .from("import_jobs")
      .update({ status: "error", last_error: "replaced" satisfies ImportErrorCode, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if (retireError) throw new ImportError(retireError.message, 500);
    // A replacement stopped halfway leaves nothing of its collection behind.
    await discardReplacement(supabase, existing);
  }

  // One collection per user. An existing one keeps its source and username until
  // the new import finishes (finishPages), so a typo or a private collection
  // never replaces what the user already has.
  const collection = await ensureCollection(supabase, userId, input.source, username);

  const job =
    input.source === "demo"
      ? { max_pages: DEMO.maxPages, sort: DEMO.sort, sort_order: DEMO.sortOrder }
      : { max_pages: null, sort: "added", sort_order: "asc" as const };

  const { data, error } = await supabase
    .from("import_jobs")
    .insert({
      user_id: userId,
      collection_id: collection,
      source: input.source,
      discogs_username: username,
      status: "queued",
      ...job,
    })
    .select("*")
    .single();

  if (error) {
    // Unique violation: another request created the active job first.
    if (error.code === "23505") {
      const again = await activeJob(supabase);
      if (again && input.sync && replacesCollection(again, wanted)) throw collectionChanged("Another collection is being imported.");
      if (again) return again;
    }
    // Check violation: the database's limit on imports started per hour.
    if (error.code === "23514") throw new ImportError(error.message, 429, "too_many");
    throw new ImportError(error.message, 500);
  }
  return data as ImportJob;
}

async function ensureCollection(supabase: SupabaseClient, userId: string, source: ImportJob["source"], username: string): Promise<string> {
  const { data: existing, error: readError } = await supabase.from("collections").select("id").maybeSingle();
  if (readError) throw new ImportError(readError.message, 500);
  if (existing) return existing.id as string;
  const { data: created, error: createError } = await supabase
    .from("collections")
    .upsert({ user_id: userId, source, discogs_username: username }, { onConflict: "user_id", ignoreDuplicates: true })
    .select("id");
  if (createError) throw new ImportError(createError.message, 500);
  if (created?.[0]) return created[0].id as string;
  // Another request created it first.
  const { data: again, error: againError } = await supabase.from("collections").select("id").single();
  if (againError || !again) throw new ImportError(againError?.message ?? "Couldn't save the collection.", 500);
  return again.id as string;
}

async function updateJob(supabase: SupabaseClient, id: string, patch: Partial<ImportJob>, expectedPage?: number) {
  let query = supabase
    .from("import_jobs")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (expectedPage !== undefined) query = query.eq("next_page", expectedPage);
  const { data, error } = await query.select("*");
  if (error) throw new ImportError(error.message, 500);
  return (data?.[0] as ImportJob | undefined) ?? null;
}

/** Processes the next page of a job. */
export async function stepImport(supabase: SupabaseClient, userId: string, jobId: string): Promise<StepResult> {
  const { data: found, error } = await supabase.from("import_jobs").select("*").eq("id", jobId).maybeSingle();
  if (error) throw new ImportError(error.message, 500);
  if (!found) throw new ImportError("Import not found.", 404);
  const job = found as ImportJob;
  if (job.status === "done" || job.status === "error") return { job };
  if (!storedJobSchema.safeParse(job).success) {
    await discardReplacement(supabase, job);
    const failed = await updateJob(supabase, job.id, { status: "error", last_error: "invalid" satisfies ImportErrorCode, finished_at: new Date().toISOString() });
    return { job: failed ?? job };
  }
  // Every page is read (next_page is past the last one): what's left is refreshing the records added by hand.
  if (job.total_pages !== null && job.next_page > job.total_pages) return refreshAdded(supabase, job);

  const page = job.next_page;
  let pageData;
  let remaining: number | null;
  try {
    ({ data: pageData, remaining } = await getCollectionPage(job.discogs_username, page, job.sort, job.sort_order));
  } catch (err) {
    if (err instanceof DiscogsError) {
      const permanent = err.status === 404 || err.status === 403 || err.status === 401;
      const attempts = job.attempts + 1;
      const failed = permanent || attempts >= MAX_ATTEMPTS;
      if (failed) await discardReplacement(supabase, job);
      const updated = await updateJob(supabase, job.id, {
        attempts,
        last_error: discogsErrorCode(err.status),
        status: failed ? "error" : "running",
        ...(failed ? { finished_at: new Date().toISOString() } : {}),
      });
      return { job: updated ?? job, retryAfterMs: failed ? undefined : (err.retryAfterMs ?? 3000) };
    }
    throw err;
  }

  const { items, totalPages, itemsTotal } = readPage(job, pageData);
  const now = new Date().toISOString();
  const rows = items.map((item) => ({
    ...mapCollectionItem(item),
    user_id: userId,
    origin: "import" as const,
    synced_at: now,
    last_seen_job_id: job.id,
  }));
  if (rows.length > 0) {
    const { error: upsertError } = await supabase
      .from("records")
      .upsert(rows, { onConflict: "user_id,discogs_instance_id" });
    if (upsertError) {
      // Check violation: the account's record quota. Retrying can't help, so the job stops here.
      if (upsertError.code === "23514") {
        await discardReplacement(supabase, job);
        const failed = await updateJob(supabase, job.id, { status: "error", last_error: "too_big" satisfies ImportErrorCode, finished_at: new Date().toISOString() });
        return { job: failed ?? job };
      }
      throw new ImportError(upsertError.message, 500);
    }
  }

  const isLast = page >= totalPages || rows.length === 0;
  // After the last page a replacement is done; a sync goes on to refresh the records added by hand, in steps of
  // their own, and is done (with its collection stamped) when there are none to refresh.
  let refresh = false;
  if (isLast) {
    const replaced = await finishPages(supabase, job, itemsTotal);
    refresh = !replaced && (await addedToRefresh(supabase, job)) > 0;
    if (!replaced && !refresh) await stampSynced(supabase, job);
  }
  const done = isLast && !refresh;

  const updated = await updateJob(
    supabase,
    job.id,
    {
      next_page: page + 1,
      items_done: Math.min(job.items_done + rows.length, itemsTotal),
      // At the end, never past the page just read: next_page past total_pages marks the refresh that follows.
      total_pages: isLast ? Math.min(totalPages, page) : totalPages,
      items_total: itemsTotal,
      attempts: 0,
      last_error: null,
      status: done ? "done" : "running",
      ...(done ? { finished_at: new Date().toISOString() } : {}),
    },
    page,
  );
  if (!updated) {
    // Another tab processed this page first; return the current state.
    const { data: current } = await supabase.from("import_jobs").select("*").eq("id", job.id).single();
    return { job: (current as ImportJob) ?? job };
  }

  return { job: updated, retryAfterMs: importPause(remaining) };
}

/**
 * What one page of a collection adds to a job: the items to save, and the
 * totals (capped for the demo). "Start from scratch" is always empty: if that
 * Discogs collection ever gains a record, nobody who started from scratch gets it.
 */
export function readPage(
  job: Pick<ImportJob, "source" | "discogs_username" | "max_pages">,
  page: DiscogsCollectionPage,
): { items: DiscogsCollectionItem[]; totalPages: number; itemsTotal: number } {
  if (job.source === "discogs" && isZeroStart(job.discogs_username)) return { items: [], totalPages: 1, itemsTotal: 0 };
  const { pages, items, per_page } = page.pagination;
  return {
    items: page.releases,
    totalPages: job.max_pages ? Math.min(pages, job.max_pages) : pages,
    itemsTotal: job.max_pages ? Math.min(items, job.max_pages * per_page) : items,
  };
}

/**
 * How long the browser waits before the next step: nothing while the shared
 * budget is comfortable, then longer the less is left (2.5 s with 29 requests
 * left, about 14 s with none), so several imports at once settle above the
 * floor that searches need.
 */
export function importPause(remaining: number | null): number | undefined {
  if (remaining === null || remaining >= IMPORT_PACE) return undefined;
  return 2500 + (IMPORT_PACE - 1 - Math.max(0, remaining)) * 400;
}

/**
 * A replacement that stops before its end (Discogs refused a page, the account's
 * record quota, another import took over) changes nothing: the rows it already
 * wrote go, so the account keeps the collection it had, as the failure notice
 * says. Only rows it created: the demo and its Discogs user's own collection
 * share records, and rows of the current collection that it merely updated stay.
 * A sync of the collection the account has keeps what it read.
 */
async function discardReplacement(supabase: SupabaseClient, job: Pick<ImportJob, "id" | "collection_id" | "source" | "discogs_username" | "created_at">) {
  const { data: collection, error } = await supabase.from("collections").select("source, discogs_username").eq("id", job.collection_id).maybeSingle();
  if (error) throw new ImportError(error.message, 500);
  if (!replacesCollection(collection, job)) return;
  const { error: deleteError } = await supabase.from("records").delete().eq("origin", "import").eq("last_seen_job_id", job.id).gte("created_at", job.created_at);
  if (deleteError) throw new ImportError(deleteError.message, 500);
}

/**
 * Every page is read. A replacement replaces the collection: every record this
 * job didn't see goes, records added by hand and shelves included, and the
 * collection takes the job's source (true). A sync sweeps the records its
 * collection no longer has (false); refreshing the records added by hand and
 * stamping the collection come after (refreshAdded).
 */
async function finishPages(supabase: SupabaseClient, job: ImportJob, expected: number): Promise<boolean> {
  const { data: collection, error: collectionError } = await supabase
    .from("collections")
    .select("source, discogs_username")
    .eq("id", job.collection_id)
    .maybeSingle();
  if (collectionError) throw new ImportError(collectionError.message, 500);

  if (replacesCollection(collection, job)) {
    // One collection per user: the new one replaces the old one entirely. Every
    // record this job didn't see goes, including records added by hand, and so do
    // the shelves (their compartments and placements cascade); the user builds
    // shelves again for the new collection. Everything left was read by this job.
    const { error: recordsError } = await supabase.from("records").delete().eq("user_id", job.user_id).or(`last_seen_job_id.is.null,last_seen_job_id.neq.${job.id}`);
    if (recordsError) throw new ImportError(recordsError.message, 500);
    const { error: furnitureError } = await supabase.from("furniture").delete().eq("user_id", job.user_id);
    if (furnitureError) throw new ImportError(furnitureError.message, 500);
    // Synced when the job started: a job picked up again later read its first pages then.
    const { error: stampError } = await supabase
      .from("collections")
      .update({ source: job.source, discogs_username: job.discogs_username, last_synced_at: syncedThrough(Date.now(), job.created_at) })
      .eq("id", job.collection_id);
    if (stampError) throw new ImportError(stampError.message, 500);
    return true;
  }

  // Pages are offsets: if a record was removed on Discogs mid-import, later ones
  // shift into a page we already read and this job never saw them. Only sweep
  // when the job saw as many records as Discogs reports; otherwise the next sync does.
  const { count: seen, error: countError } = await supabase
    .from("records")
    .select("id", { count: "exact", head: true })
    .eq("origin", "import")
    .eq("last_seen_job_id", job.id);
  if (countError) throw new ImportError(countError.message, 500);
  if ((seen ?? 0) >= expected) {
    const { error: sweepError } = await supabase
      .from("records")
      .delete()
      .eq("origin", "import")
      .or(`last_seen_job_id.is.null,last_seen_job_id.neq.${job.id}`);
    if (sweepError) throw new ImportError(sweepError.message, 500);
  }
  return false;
}

/**
 * Which records added by hand a sync refreshes: those refreshed before the
 * returned time. A sync the collection was due for (over six hours old when
 * the job started, which is also the case when it's tried again after one that
 * left a record behind) leaves those refreshed within the hour for the next
 * one; one asked for while it was still fresh ("Update now", which gives guests
 * six more hours) refreshes them all.
 */
async function refreshBefore(supabase: SupabaseClient, job: ImportJob): Promise<string> {
  const { data, error } = await supabase.from("collections").select("last_synced_at").eq("id", job.collection_id).maybeSingle();
  if (error) throw new ImportError(error.message, 500);
  const started = Date.parse(job.created_at);
  const due = isStale((data?.last_synced_at as string | null | undefined) ?? null, started);
  return new Date(due ? started - REFRESH_AFTER_MS : started).toISOString();
}

/**
 * The records added by hand this job still has to refresh: refreshed before
 * `before`, and not tried by it yet (a record it tried carries its id in
 * last_seen_job_id, which only the sweep of imported records reads).
 */
const notRefreshed = (supabase: SupabaseClient, job: ImportJob, before: string, columns: string, options?: { count: "exact"; head: true }) =>
  supabase
    .from("records")
    .select(columns, options)
    .eq("origin", "added")
    .not("discogs_release_id", "is", null)
    .lt("synced_at", before)
    .or(`last_seen_job_id.is.null,last_seen_job_id.neq.${job.id}`);

async function addedToRefresh(supabase: SupabaseClient, job: ImportJob): Promise<number> {
  const { count, error } = await notRefreshed(supabase, job, await refreshBefore(supabase, job), "id", { count: "exact", head: true });
  if (error) throw new ImportError(error.message, 500);
  return count ?? 0;
}

/**
 * Records added by hand aren't in the Discogs collection, so a sync refreshes
 * them from /releases (see refreshBefore for which ones), oldest first, a few
 * per step, at the import's pace (the browser waits between steps as the
 * shared budget asks). A release gone from Discogs (404, asked twice) takes its
 * record with it: its data can't be kept fresh, just as a record removed from a
 * Discogs collection goes at the next sync; the step counts it, so the owner is
 * told. One Discogs can't serve right now is passed over until the next sync, so
 * it doesn't hold up the others. When Discogs keeps refusing, the job ends with
 * the rest as they were. Either way the collection's sync time (stampSynced) says
 * how old the oldest is, so the next check comes in time.
 */
async function refreshAdded(supabase: SupabaseClient, job: ImportJob): Promise<StepResult> {
  const before = await refreshBefore(supabase, job);
  const { data, error } = await notRefreshed(supabase, job, before, "id, discogs_release_id").order("synced_at", { ascending: true }).limit(REFRESH_PER_STEP);
  if (error) throw new ImportError(error.message, 500);
  const batch = (data ?? []) as unknown as Array<{ id: string; discogs_release_id: number }>;
  let remaining: number | null = null;
  let handled = 0;
  let removed = 0;
  const counted = (result: StepResult): StepResult => (removed > 0 ? { ...result, removed } : result);
  for (const record of batch) {
    try {
      const fetched = await unlessGoneTwice(
        () => getRelease(record.discogs_release_id, "import"),
        (err) => err instanceof DiscogsError && err.status === 404,
      );
      remaining = fetched.remaining;
      const { error: saveError } = await supabase
        .from("records")
        .update({ ...mapRelease(fetched.data), discogs_instance_id: null, synced_at: new Date().toISOString(), last_seen_job_id: job.id })
        .eq("id", record.id);
      if (saveError) throw new ImportError(saveError.message, 500);
    } catch (err) {
      if (!(err instanceof DiscogsError)) throw err;
      if (err.status === 404) {
        const { error: deleteError } = await supabase.from("records").delete().eq("id", record.id);
        if (deleteError) throw new ImportError(deleteError.message, 500);
        removed++;
      } else {
        // Discogs busy (429) is about the shared budget, not this record: it's tried again after the pause. Any other
        // failure passes this record over until the next sync. Either way the step stops and pauses; a few steps in a
        // row without progress, and the rest stays as it was until the next sync.
        if (err.status !== 429) {
          const { error: markError } = await supabase.from("records").update({ last_seen_job_id: job.id }).eq("id", record.id);
          if (markError) throw new ImportError(markError.message, 500);
        }
        const attempts = handled > 0 ? 1 : job.attempts + 1;
        if (attempts >= MAX_ATTEMPTS) return counted(await finishRefresh(supabase, job));
        const updated = await updateJob(supabase, job.id, { attempts, last_error: discogsErrorCode(err.status) });
        return counted({ job: updated ?? job, retryAfterMs: err.retryAfterMs ?? 3000 });
      }
    }
    handled++;
    // Leave the rest of the shared budget to other people: the next step goes on after a pause.
    if (remaining !== null && remaining < IMPORT_PACE) break;
  }
  if (handled < batch.length || batch.length === REFRESH_PER_STEP) {
    const updated = await updateJob(supabase, job.id, { attempts: 0, last_error: null });
    return counted({ job: updated ?? job, retryAfterMs: importPause(remaining) });
  }
  return counted(await finishRefresh(supabase, job));
}

async function finishRefresh(supabase: SupabaseClient, job: ImportJob): Promise<StepResult> {
  await stampSynced(supabase, job);
  const updated = await updateJob(supabase, job.id, { status: "done", attempts: 0, last_error: null, finished_at: new Date().toISOString() });
  return { job: updated ?? job };
}

/**
 * The collection's sync time is the oldest Discogs data it keeps: the job read
 * every imported record since it started (a job picked up again later, within
 * five hours, read its first pages then), and each record added by hand carries
 * its own time (refreshed by this job, added since, or left as it was while
 * Discogs refused). The open tab, the next visit, and guest links go by it, and
 * so does the nightly purge of inactive accounts, so it never goes further back
 * than a day (syncedThrough).
 */
async function stampSynced(supabase: SupabaseClient, job: ImportJob) {
  const { data: oldest, error } = await supabase
    .from("records")
    .select("synced_at")
    .eq("origin", "added")
    .not("discogs_release_id", "is", null)
    .order("synced_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new ImportError(error.message, 500);
  const { error: stampError } = await supabase
    .from("collections")
    .update({ last_synced_at: syncedThrough(Date.now(), job.created_at, oldest?.synced_at as string | undefined) })
    .eq("id", job.collection_id);
  if (stampError) throw new ImportError(stampError.message, 500);
}

/**
 * A collection synced `now` whose Discogs data came at these times (when its job started, when its oldest record
 * added by hand was refreshed): the earliest of them, never later than `now`, and never further back than a day
 * (syncStamp), so the nightly purge never takes it for an inactive account. Missing or unreadable times don't count.
 */
export function syncedThrough(now: number, ...times: Array<string | null | undefined>): string {
  let oldest = now;
  for (const time of times) {
    const at = time ? Date.parse(time) : NaN;
    if (Number.isFinite(at)) oldest = Math.min(oldest, at);
  }
  return syncStamp(oldest, now);
}
