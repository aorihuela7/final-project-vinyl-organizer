import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type Row } from "@/test/fake-supabase";
import type { DiscogsCollectionPage } from "@/lib/discogs/types";

/**
 * Import jobs step by step, against an in-memory database and a Discogs that
 * the test plays: what a job leaves behind when it stops, and what a finished
 * sync refreshes and stamps.
 */

vi.mock("@/lib/discogs/client", async (original) => ({
  ...(await original<typeof import("@/lib/discogs/client")>()),
  getCollectionPage: vi.fn(),
  getRelease: vi.fn(),
}));

const discogs = await import("@/lib/discogs/client");
const { startImport, stepImport } = await import("./service");
const { DiscogsError } = discogs;

const HOUR = 60 * 60 * 1000;
const T0 = new Date("2026-11-27T10:00:00.000Z").getTime();
const at = (ms: number) => new Date(T0 + ms).toISOString();

/** A collection page of Discogs: the releases with these instance ids, out of `items` records in `pages` pages. */
function page(instances: number[], pages: number, items = pages * 100): { data: DiscogsCollectionPage; remaining: number } {
  return {
    remaining: 59,
    data: {
      pagination: { page: 1, pages, per_page: 100, items },
      releases: instances.map((instance) => ({
        id: 9000 + instance,
        instance_id: instance,
        basic_information: { id: 9000 + instance, title: `Title ${instance}`, artists: [{ name: `Artist ${instance}` }], formats: [{ name: "Vinyl", descriptions: ["LP"] }] },
      })),
    },
  };
}

/** A record of the account, imported (with its instance id) or added by hand. */
function record(id: string, over: Row = {}): Row {
  return {
    id,
    user_id: "user_a",
    discogs_release_id: 1000,
    discogs_instance_id: null,
    artist: "Someone",
    title: id,
    origin: "import",
    last_seen_job_id: "job-old",
    created_at: at(-24 * HOUR),
    synced_at: at(-7 * HOUR),
    ...over,
  };
}

function job(over: Row = {}): Row {
  return {
    id: "job-1",
    user_id: "user_a",
    collection_id: "c1",
    source: "discogs",
    discogs_username: "aorihuelar",
    max_pages: null,
    sort: "added",
    sort_order: "asc",
    status: "running",
    next_page: 1,
    total_pages: null,
    items_total: null,
    items_done: 0,
    attempts: 0,
    last_error: null,
    created_at: at(0),
    updated_at: at(0),
    finished_at: null,
    ...over,
  };
}

const demo = { id: "c1", user_id: "user_a", source: "demo", discogs_username: "aorihuelar", last_synced_at: at(-7 * HOUR) };
const own = { id: "c1", user_id: "user_a", source: "discogs", discogs_username: "aorihuelar", last_synced_at: at(-7 * HOUR) };
const ids = (rows: Row[] | undefined) => (rows ?? []).map((r) => r.id).sort();

beforeEach(() => {
  vi.useFakeTimers({ now: T0 + 1000 });
  vi.mocked(discogs.getCollectionPage).mockReset();
  vi.mocked(discogs.getRelease).mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a replacement that stops halfway", () => {
  /**
   * The demo (records 1 and 2, from Discogs user aorihuelar) replaced by aorihuelar's own collection: its first
   * page brings record 1 again (the same copy) and record 3, then Discogs refuses the second page.
   */
  async function halfway(second: () => Promise<never>, collection: Row = demo) {
    const { client, db } = fakeSupabase({
      collections: [{ ...collection }],
      records: [record("d1", { discogs_instance_id: 1 }), record("d2", { discogs_instance_id: 2 })],
      import_jobs: [job()],
    });
    vi.mocked(discogs.getCollectionPage).mockResolvedValueOnce(page([1, 3], 2)).mockImplementationOnce(second);
    const first = await stepImport(client, "user_a", "job-1");
    expect(first.job.status).toBe("running");
    expect(ids(db.tables.records)).toHaveLength(3);
    vi.setSystemTime(T0 + 5000);
    const second_ = await stepImport(client, "user_a", "job-1");
    return { db, job: second_.job };
  }

  it("leaves the collection the account had, when Discogs refuses a page", async () => {
    const { db, job: stopped } = await halfway(() => Promise.reject(new DiscogsError("Private.", 403)));
    expect(stopped).toMatchObject({ status: "error", last_error: "private" });
    // Record 3 came with the import and goes; records 1 and 2 were the demo's, and stay (1 was only updated).
    expect(ids(db.tables.records)).toEqual(["d1", "d2"]);
  });

  it("leaves the collection the account had, when the account's record quota stops it", async () => {
    const { client, db } = fakeSupabase({
      collections: [{ ...demo }],
      records: [record("d1", { discogs_instance_id: 1 }), record("d2", { discogs_instance_id: 2 })],
      import_jobs: [job()],
    });
    vi.mocked(discogs.getCollectionPage).mockResolvedValueOnce(page([1, 3], 2)).mockResolvedValueOnce(page([4, 5], 2));
    await stepImport(client, "user_a", "job-1");
    db.fail = (table, op) => (table === "records" && op === "upsert" ? { message: "Too many records.", code: "23514" } : undefined);
    const { job: stopped } = await stepImport(client, "user_a", "job-1");
    expect(stopped).toMatchObject({ status: "error", last_error: "too_big" });
    expect(ids(db.tables.records)).toEqual(["d1", "d2"]);
  });

  it("is a sync, not a replacement, when it updates the collection the account has: what it read stays", async () => {
    const { db, job: stopped } = await halfway(() => Promise.reject(new DiscogsError("Private.", 403)), own);
    expect(stopped).toMatchObject({ status: "error", last_error: "private" });
    expect(db.tables.records).toHaveLength(3);
  });

  it("leaves nothing behind when another import of another collection retires it", async () => {
    const { client, db } = fakeSupabase({
      collections: [{ ...demo }],
      records: [record("d1", { discogs_instance_id: 1 }), record("d2", { discogs_instance_id: 2 })],
      import_jobs: [job()],
    });
    vi.mocked(discogs.getCollectionPage).mockResolvedValueOnce(page([1, 3], 2));
    await stepImport(client, "user_a", "job-1");
    // Another tab asks for the collection of "bob" while the first one runs.
    const next = await startImport(client, "user_a", { source: "discogs", username: "bob" });
    expect(next).toMatchObject({ discogs_username: "bob", status: "queued" });
    expect(db.tables.import_jobs!.find((j) => j.id === "job-1")).toMatchObject({ status: "error", last_error: "replaced" });
    expect(ids(db.tables.records)).toEqual(["d1", "d2"]);
  });
});
