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
const { startImport, stepImport, syncedThrough } = await import("./service");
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

describe("a sync's records added by hand", () => {
  /** What Discogs answers for a release: its current data, and how much of the shared budget is left. */
  function release(id: number, remaining = 59) {
    return { remaining, data: { id, title: `Fresh ${id}`, artists: [{ name: "Fresh artist" }], formats: [{ name: "Vinyl", descriptions: ["LP"] }] } };
  }
  const added = (n: number, syncedAt: string) => record(`a${n}`, { origin: "added", discogs_release_id: 500 + n, synced_at: syncedAt });

  /** The account's own collection (records 1 and 2) and these records added by hand; a sync of it starts at T0. */
  function account(addedRecords: Row[], over: Row = {}) {
    return fakeSupabase({
      collections: [{ ...own }],
      records: [record("i1", { discogs_instance_id: 1 }), record("i2", { discogs_instance_id: 2 }), ...addedRecords],
      import_jobs: [job({ discogs_username: "aorihuelar", ...over })],
    });
  }

  /** Steps the job until it's done (at most `max` steps), a second apart; the steps' answers. */
  async function run(client: Parameters<typeof stepImport>[0], max = 20) {
    const steps = [];
    for (let i = 0; i < max; i++) {
      vi.setSystemTime(Date.now() + 1000);
      const step = await stepImport(client, "user_a", "job-1");
      steps.push(step);
      if (step.job.status !== "running") break;
    }
    return steps;
  }

  it("are all refreshed after the pages, oldest first, a few per step", async () => {
    // Twelve records added over the last day, the last one five hours after the last sync (two hours old).
    const records = Array.from({ length: 11 }, (_, i) => added(i, at(-(20 - i) * HOUR)));
    const { client, db } = account([...records, added(11, at(-2 * HOUR))]);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => release(id));
    const steps = await run(client);
    // The page, then ten records, then the last two.
    expect(steps.map((s) => s.job.status)).toEqual(["running", "running", "done"]);
    expect(vi.mocked(discogs.getRelease).mock.calls.map(([id]) => id)).toEqual([500, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511]);
    const rows = db.tables.records!.filter((r) => r.origin === "added");
    expect(rows.every((r) => r.title === `Fresh ${r.discogs_release_id}` && Date.parse(r.synced_at as string) > T0)).toBe(true);
    // The collection counts as synced when the job started: everything it keeps was read from Discogs since.
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(0));
  });

  it("leave the rest of Discogs' shared budget to other people, going on after a pause", async () => {
    const { client } = account([added(1, at(-7 * HOUR)), added(2, at(-7 * HOUR)), added(3, at(-7 * HOUR))]);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => release(id, 12));
    const steps = await run(client);
    // One release per step while the budget is under the import's pace, each followed by a pause.
    expect(steps.map((s) => s.job.status)).toEqual(["running", "running", "running", "done"]);
    expect(steps[1]!.retryAfterMs).toBeGreaterThan(0);
  });

  it("lose a record whose release Discogs says twice is gone, instead of showing its data forever, and say how many", async () => {
    const { client, db } = account([added(1, at(-7 * HOUR)), added(2, at(-7 * HOUR))]);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => (id === 501 ? Promise.reject(new DiscogsError("Release not found.", 404)) : release(id)));
    const steps = await run(client);
    expect(steps.at(-1)!.job.status).toBe("done");
    // Asked once more before it's believed.
    expect(vi.mocked(discogs.getRelease).mock.calls.map(([id]) => id)).toEqual([501, 501, 502]);
    expect(ids(db.tables.records)).toEqual(["a2", "i1", "i2"]);
    // The browser tells the owner after the sync.
    expect(steps.reduce((n, s) => n + (s.removed ?? 0), 0)).toBe(1);
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(0));
  });

  it("keep a record when Discogs says once that its release is gone but has it when asked again", async () => {
    const { client, db } = account([added(1, at(-7 * HOUR))]);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    let glitch = 1;
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => (glitch-- > 0 ? Promise.reject(new DiscogsError("Release not found.", 404)) : release(id)));
    const steps = await run(client);
    expect(steps.at(-1)!.job.status).toBe("done");
    expect(db.tables.records!.find((r) => r.id === "a1")!.title).toBe("Fresh 501");
    expect(steps.some((s) => s.removed)).toBe(false);
  });

  it("stay as they were when Discogs keeps refusing, and the collection's sync time says how old they are", async () => {
    const { client, db } = account([added(1, at(-7 * HOUR)), added(2, at(-6.5 * HOUR))]);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockRejectedValue(new DiscogsError("Discogs is busy right now.", 429, 4000));
    const steps = await run(client);
    // The page, four tries that wait as Discogs says, then the job ends: the pages were read.
    expect(steps.map((s) => s.job.status)).toEqual(["running", "running", "running", "running", "running", "done"]);
    expect(steps[1]!.retryAfterMs).toBe(4000);
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(-7 * HOUR));
  });

  it("refreshed less than an hour before a sync the collection was due for are left for the next one", async () => {
    // Over six hours old: two records were added (and fetched) in the last half hour.
    const { client, db } = account([added(1, at(-30 * 60_000)), added(2, at(-10 * 60_000)), added(3, at(-7 * HOUR))]);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => release(id));
    const steps = await run(client);
    expect(steps.at(-1)!.job.status).toBe("done");
    expect(vi.mocked(discogs.getRelease).mock.calls.map(([id]) => id)).toEqual([503]);
    // The sync time says how old the oldest one left is, so the next sync comes in time for it.
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(-30 * 60_000));
  });

  it("are all refreshed by an update asked for while the collection was still fresh (six more hours for guests)", async () => {
    // "Update now" half an hour after a sync.
    const { client, db } = account([added(1, at(-30 * 60_000)), added(2, at(-10 * 60_000))]);
    db.tables.collections![0]!.last_synced_at = at(-30 * 60_000);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => release(id));
    const steps = await run(client);
    expect(steps.at(-1)!.job.status).toBe("done");
    expect(vi.mocked(discogs.getRelease).mock.calls.map(([id]) => id)).toEqual([501, 502]);
    // Six more hours from when the update started.
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(0));
  });

  it("pass over a release Discogs can't serve right now, so it doesn't hold up the others", async () => {
    const { client, db } = account([added(1, at(-9 * HOUR)), added(2, at(-8 * HOUR)), added(3, at(-7 * HOUR))]);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => (id === 501 ? Promise.reject(new DiscogsError("Discogs isn't responding.", 502)) : release(id)));
    const steps = await run(client);
    expect(steps.at(-1)!.job.status).toBe("done");
    expect(vi.mocked(discogs.getRelease).mock.calls.map(([id]) => id)).toEqual([501, 502, 503]);
    expect(db.tables.records!.find((r) => r.id === "a2")!.title).toBe("Fresh 502");
    // The one passed over stays as it was, and the collection is as old as it: the next sync tries it again.
    expect(db.tables.records!.find((r) => r.id === "a1")!.title).toBe("a1");
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(-9 * HOUR));
  });

  it("never make an account that syncs every day look inactive to the nightly purge, however long Discogs refuses one", async () => {
    // Added a hundred days ago; Discogs has answered 502 for its release ever since. The account synced yesterday.
    const { client, db } = account([added(1, at(-100 * 24 * HOUR))]);
    db.tables.collections![0]!.last_synced_at = at(-24 * HOUR);
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    vi.mocked(discogs.getRelease).mockRejectedValue(new DiscogsError("Discogs isn't responding.", 502));
    const steps = await run(client);
    expect(steps.at(-1)!.job.status).toBe("done");
    // The purge empties accounts not synced for 90 days: this one reads as synced within the last day, and still
    // as over six hours old, so the next sync comes in time to try that record again.
    const stamp = Date.parse(db.tables.collections![0]!.last_synced_at as string);
    expect(Date.now() - stamp).toBeLessThanOrEqual(24 * HOUR);
    expect(Date.now() - stamp).toBeGreaterThan(6 * HOUR);
    expect(db.tables.records!.find((r) => r.id === "a1")!.synced_at).toBe(at(-100 * 24 * HOUR));
  });

  it("keep going while Discogs refuses only now and then", async () => {
    const { client, db } = account(Array.from({ length: 6 }, (_, i) => added(i, at(-(10 - i) * HOUR))));
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([1, 2], 1, 2));
    // Every other request is refused: each step refreshes one record, then waits.
    let n = 0;
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => (n++ % 2 === 1 ? Promise.reject(new DiscogsError("Discogs is busy right now.", 429, 2000)) : release(id)));
    const steps = await run(client);
    expect(steps.at(-1)!.job.status).toBe("done");
    expect(db.tables.records!.filter((r) => r.origin === "added").every((r) => Date.parse(r.synced_at as string) > T0)).toBe(true);
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(0));
  });

  it("are refreshed for a collection started from scratch, and for the demo, past its last page", async () => {
    // Started from scratch: the Discogs collection behind it is empty, every record was added by hand.
    const scratch = fakeSupabase({
      collections: [{ ...own, discogs_username: "aorihuelam" }],
      records: [added(1, at(-7 * HOUR))],
      import_jobs: [job({ discogs_username: "aorihuelam" })],
    });
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([], 1, 0));
    vi.mocked(discogs.getRelease).mockImplementation(async (id) => release(id));
    expect((await run(scratch.client)).map((s) => s.job.status)).toEqual(["running", "done"]);
    expect(scratch.db.tables.records![0]!.title).toBe("Fresh 501");

    // The demo stops at its tenth page; the refresh after it is still a valid job.
    const demoAccount = fakeSupabase({
      collections: [{ ...demo }],
      records: [added(2, at(-7 * HOUR))],
      import_jobs: [job({ source: "demo", sort_order: "desc", max_pages: 10, next_page: 10, total_pages: 10 })],
    });
    vi.mocked(discogs.getCollectionPage).mockResolvedValue(page([7], 12));
    const steps = await run(demoAccount.client);
    expect(steps.map((s) => [s.job.status, s.job.next_page])).toEqual([
      ["running", 11],
      ["done", 11],
    ]);
    expect(demoAccount.db.tables.records!.find((r) => r.id === "a2")!.title).toBe("Fresh 502");
  });
});

describe("an import left running", () => {
  it("counts the collection as synced when it started, though it was picked up again hours later", async () => {
    // The tab closed after the first page; the next visit, four hours later, picks the job up at the second.
    const { client, db } = fakeSupabase({ collections: [{ ...own }], records: [], import_jobs: [job()] });
    vi.mocked(discogs.getCollectionPage).mockResolvedValueOnce(page([1, 2], 2, 4)).mockResolvedValueOnce(page([3, 4], 2, 4));
    expect((await stepImport(client, "user_a", "job-1")).job.status).toBe("running");
    vi.setSystemTime(T0 + 4 * HOUR);
    expect((await stepImport(client, "user_a", "job-1")).job.status).toBe("done");
    // Records 1 and 2 hold what Discogs said four hours ago: the collection is as old as they are, not just synced.
    expect(db.tables.collections![0]!.last_synced_at).toBe(at(0));
  });

  it("is picked up again within five hours", async () => {
    const { client, db } = fakeSupabase({ collections: [{ ...own }], records: [], import_jobs: [job({ next_page: 9 })] });
    vi.setSystemTime(T0 + 4.5 * HOUR);
    const resumed = await startImport(client, "user_a", { source: "discogs", username: "aorihuelar", sync: true });
    expect(resumed).toMatchObject({ id: "job-1", next_page: 9 });
    expect(db.tables.import_jobs).toHaveLength(1);
  });

  it("is retired after five hours, quietly, and a new one reads the collection again", async () => {
    const { client, db } = fakeSupabase({ collections: [{ ...own }], records: [record("i1", { discogs_instance_id: 1, last_seen_job_id: "job-1" })], import_jobs: [job({ next_page: 9 })] });
    vi.setSystemTime(T0 + 5.5 * HOUR);
    const fresh = await startImport(client, "user_a", { source: "discogs", username: "aorihuelar", sync: true });
    expect(fresh).toMatchObject({ status: "queued", discogs_username: "aorihuelar" });
    expect(fresh.id).not.toBe("job-1");
    // "replaced": a tab still following it stops without a word.
    expect(db.tables.import_jobs!.find((j) => j.id === "job-1")).toMatchObject({ status: "error", last_error: "replaced" });
    // A sync keeps what it read.
    expect(ids(db.tables.records)).toEqual(["i1"]);
  });

  it("starts over when it was replacing the collection, leaving nothing of its first pages behind", async () => {
    // The demo, being replaced by aorihuelar's own collection: the first page brought record 3, then the tab closed.
    const { client, db } = fakeSupabase({
      collections: [{ ...demo }],
      records: [record("d1", { discogs_instance_id: 1 }), record("d2", { discogs_instance_id: 2 })],
      import_jobs: [job()],
    });
    vi.mocked(discogs.getCollectionPage).mockResolvedValueOnce(page([1, 3], 2));
    await stepImport(client, "user_a", "job-1");
    expect(db.tables.records).toHaveLength(3);
    vi.setSystemTime(T0 + 6 * HOUR);
    const fresh = await startImport(client, "user_a", { source: "discogs", username: "aorihuelar" });
    expect(fresh).toMatchObject({ status: "queued", discogs_username: "aorihuelar" });
    expect(fresh.id).not.toBe("job-1");
    expect(ids(db.tables.records)).toEqual(["d1", "d2"]);
  });
});

describe("a collection's sync time", () => {
  it("is the oldest Discogs data it keeps, never later than now", () => {
    const now = T0;
    expect(syncedThrough(now, null)).toBe(at(0));
    expect(syncedThrough(now, at(-2 * HOUR))).toBe(at(-2 * HOUR));
    expect(syncedThrough(now, at(HOUR))).toBe(at(0));
    expect(syncedThrough(now, "not a date")).toBe(at(0));
  });

  it("goes no further back than a day, which is as stale for the six-hour rule and never looks inactive to the purge", () => {
    expect(syncedThrough(T0, at(-100 * 24 * HOUR))).toBe(at(-24 * HOUR));
  });

  it("is the earliest of when its job started and when its oldest record added by hand was refreshed", () => {
    expect(syncedThrough(T0, at(-HOUR), at(-2 * HOUR))).toBe(at(-2 * HOUR));
    expect(syncedThrough(T0, at(-3 * HOUR), at(-2 * HOUR))).toBe(at(-3 * HOUR));
    expect(syncedThrough(T0, at(-3 * HOUR), null)).toBe(at(-3 * HOUR));
  });
});
