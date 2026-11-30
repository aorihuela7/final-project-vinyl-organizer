import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ImportError, startImport } from "./service";

type Row = Record<string, unknown>;

/**
 * Just the queries startImport makes: the account's collection, its active
 * job, retiring a job, and inserting one. Every write is recorded.
 */
function fakeDb(db: { collection: Row | null; activeJob: Row | null }) {
  const writes: Array<{ table: string; op: string; value: unknown }> = [];
  const from = (table: string) => {
    let op = "select";
    let value: unknown = null;
    const result = () => {
      if (op === "update") {
        writes.push({ table, op, value });
        return { data: null, error: null };
      }
      if (op === "insert") {
        writes.push({ table, op, value });
        return { data: { id: "job-new", status: "queued", ...(value as Row) }, error: null };
      }
      if (op === "upsert") {
        writes.push({ table, op, value });
        return { data: [{ id: "c-new" }], error: null };
      }
      if (table === "collections") return { data: db.collection, error: null };
      return { data: db.activeJob, error: null };
    };
    const query = {
      select: () => query,
      in: () => query,
      order: () => query,
      limit: () => query,
      eq: () => query,
      update: (v: unknown) => ((op = "update"), (value = v), query),
      insert: (v: unknown) => ((op = "insert"), (value = v), query),
      upsert: (v: unknown) => ((op = "upsert"), (value = v), query),
      maybeSingle: async () => result(),
      single: async () => result(),
      then: (resolve: (r: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject),
    };
    return query;
  };
  return { client: { from } as unknown as SupabaseClient, writes };
}

const demoCollection = { id: "c1", source: "demo", discogs_username: "aorihuelar" };
const scratchCollection = { id: "c1", source: "discogs", discogs_username: "aorihuelam" };

async function refusal(promise: Promise<unknown>) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  return err instanceof ImportError ? { status: err.status, code: err.code } : err;
}

describe("starting a sync", () => {
  it("starts one for the collection the account has", async () => {
    const { client, writes } = fakeDb({ collection: demoCollection, activeJob: null });
    const job = await startImport(client, "user_a", { source: "demo", sync: true });
    expect(job).toMatchObject({ source: "demo", discogs_username: "aorihuelar" });
    expect(writes.map((w) => `${w.table}.${w.op}`)).toEqual(["import_jobs.insert"]);
  });

  it("is refused once another tab or device replaced the collection, and changes nothing", async () => {
    // A tab that still shows the demo, while the account started from scratch since.
    const { client, writes } = fakeDb({ collection: scratchCollection, activeJob: null });
    expect(await refusal(startImport(client, "user_a", { source: "demo", sync: true }))).toEqual({ status: 409, code: "collection_changed" });
    expect(writes).toEqual([]);
  });

  it("is refused for an account without a collection", async () => {
    const { client, writes } = fakeDb({ collection: null, activeJob: null });
    expect(await refusal(startImport(client, "user_a", { source: "discogs", username: "alice", sync: true }))).toEqual({ status: 409, code: "collection_changed" });
    expect(writes).toEqual([]);
  });

  it("never retires a replacement started elsewhere", async () => {
    const replacing = { id: "job-r", status: "running", source: "discogs", discogs_username: "alice" };
    const { client, writes } = fakeDb({ collection: demoCollection, activeJob: replacing });
    expect(await refusal(startImport(client, "user_a", { source: "demo", sync: true }))).toEqual({ status: 409, code: "collection_changed" });
    expect(writes).toEqual([]);
  });

  it("joins another tab's sync of the same collection", async () => {
    const running = { id: "job-s", status: "running", source: "discogs", discogs_username: "Alice", created_at: new Date(Date.now() - 60_000).toISOString() };
    const { client, writes } = fakeDb({ collection: { id: "c1", source: "discogs", discogs_username: "alice" }, activeJob: running });
    expect(await startImport(client, "user_a", { source: "discogs", username: "alice", sync: true })).toBe(running);
    expect(writes).toEqual([]);
  });

  it("doesn't join one left running for over five hours: it retires it and starts its own", async () => {
    const left = { id: "job-s", status: "running", source: "discogs", discogs_username: "alice", created_at: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString() };
    const { client, writes } = fakeDb({ collection: { id: "c1", source: "discogs", discogs_username: "alice" }, activeJob: left });
    const job = await startImport(client, "user_a", { source: "discogs", username: "alice", sync: true });
    expect(job).toMatchObject({ id: "job-new", source: "discogs", discogs_username: "alice" });
    expect(writes.map((w) => `${w.table}.${w.op}`)).toEqual(["import_jobs.update", "import_jobs.insert"]);
    expect(writes[0]!.value).toMatchObject({ status: "error", last_error: "replaced" });
  });
});

describe("an import the user asked for", () => {
  it("still replaces another collection's running import", async () => {
    const running = { id: "job-s", status: "running", source: "demo", discogs_username: "aorihuelar" };
    const { client, writes } = fakeDb({ collection: demoCollection, activeJob: running });
    const job = await startImport(client, "user_a", { source: "discogs", username: "alice" });
    expect(job).toMatchObject({ source: "discogs", discogs_username: "alice" });
    expect(writes.map((w) => `${w.table}.${w.op}`)).toEqual(["import_jobs.update", "import_jobs.insert"]);
    expect(writes[0]!.value).toMatchObject({ status: "error", last_error: "replaced" });
  });
});
