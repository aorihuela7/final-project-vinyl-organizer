/**
 * Import jobs: one page of 100 per step, upserted by discogs_instance_id.
 * The browser asks for the next step; if the tab closes, the job stays in the
 * database and resumes. When a full sync finishes, records the job didn't see
 * are deleted (and lose their placement through the foreign key).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO, FRESHNESS_MS, isZeroStart } from "@/lib/config";
import { DiscogsError, IMPORT_PACE, getCollectionPage, getRelease } from "@/lib/discogs/client";
import { mapCollectionItem, mapRelease } from "@/lib/discogs/map";
import type { DiscogsCollectionItem, DiscogsCollectionPage } from "@/lib/discogs/types";
import { replacesCollection } from "./replace";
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

export type StepResult = { job: ImportJob; retryAfterMs?: number };

const MAX_ATTEMPTS = 5;
/** Added records refreshed per finished sync (each costs one Discogs request). */
const MAX_ADDED_REFRESH = 25;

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
 * Starts an import, or returns the active one (one active job per user).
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
    if (!replacesCollection(existing, wanted)) return existing;
    // A replacement started elsewhere: a sync never retires it.
    if (input.sync) throw collectionChanged("Another collection is being imported.");
    // A different collection was asked for: retire the active job and start the new one.
    const { error: retireError } = await supabase
      .from("import_jobs")
      .update({ status: "error", last_error: "replaced" satisfies ImportErrorCode, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if (retireError) throw new ImportError(retireError.message, 500);
    // A replacement stopped halfway leaves nothing of its collection behind.
    await discardReplacement(supabase, existing);
  }

  // One collection per user. An existing one keeps its source and username until
  // the new import finishes (finishSync), so a typo or a private collection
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
  if (isLast) await finishSync(supabase, job, itemsTotal);

  const updated = await updateJob(
    supabase,
    job.id,
    {
      next_page: page + 1,
      items_done: Math.min(job.items_done + rows.length, itemsTotal),
      total_pages: totalPages,
      items_total: itemsTotal,
      attempts: 0,
      last_error: null,
      status: isLast ? "done" : "running",
      ...(isLast ? { finished_at: new Date().toISOString() } : {}),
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

/** End of a full sync: sweep unseen records, refresh added ones, stamp the collection. */
async function finishSync(supabase: SupabaseClient, job: ImportJob, expected: number) {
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
    // shelves again for the new collection.
    const { error: recordsError } = await supabase.from("records").delete().eq("user_id", job.user_id).or(`last_seen_job_id.is.null,last_seen_job_id.neq.${job.id}`);
    if (recordsError) throw new ImportError(recordsError.message, 500);
    const { error: furnitureError } = await supabase.from("furniture").delete().eq("user_id", job.user_id);
    if (furnitureError) throw new ImportError(furnitureError.message, 500);
    const { error: stampError } = await supabase
      .from("collections")
      .update({ source: job.source, discogs_username: job.discogs_username, last_synced_at: new Date().toISOString() })
      .eq("id", job.collection_id);
    if (stampError) throw new ImportError(stampError.message, 500);
    return;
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

  // Records added by hand aren't in the Discogs collection: refresh them from
  // /releases so they also meet the 6-hour freshness rule.
  const staleBefore = new Date(Date.now() - FRESHNESS_MS).toISOString();
  const { data: added } = await supabase
    .from("records")
    .select("id, discogs_release_id")
    .eq("origin", "added")
    .lt("synced_at", staleBefore)
    .limit(MAX_ADDED_REFRESH);
  for (const record of added ?? []) {
    if (!record.discogs_release_id) continue;
    try {
      const { data, remaining } = await getRelease(record.discogs_release_id, "import");
      const fresh = mapRelease(data);
      await supabase
        .from("records")
        .update({ ...fresh, discogs_instance_id: null, synced_at: new Date().toISOString() })
        .eq("id", record.id);
      // Leave the rest of the shared budget to other people; the next sync refreshes the others.
      if (remaining !== null && remaining < IMPORT_PACE) break;
    } catch (err) {
      // Keep the old copy; the next sync tries again. Discogs being busy stops the refresh.
      if (err instanceof DiscogsError && err.status === 429) break;
    }
  }

  await supabase.from("collections").update({ last_synced_at: new Date().toISOString() }).eq("id", job.collection_id);
}
