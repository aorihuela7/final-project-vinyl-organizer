import { describe, expect, it } from "vitest";
import { fakeSupabase } from "@/test/fake-supabase";
import { lowerSyncedAtRemote } from "./remote";

/** Bringing a collection's sync time back when a record is kept from an older copy of its Discogs data. */
describe("lowering a collection's sync time", () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const now = new Date("2026-11-30T10:00:00.000Z").getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const collection = (lastSyncedAt: string) => fakeSupabase({ collections: [{ id: "c1", user_id: "user_a", last_synced_at: lastSyncedAt }] });

  it("brings it back to the record's time", async () => {
    const { client, db } = collection(ago(0));
    await lowerSyncedAtRemote(client, "c1", ago(20 * 60_000), now);
    expect(db.tables.collections![0]!.last_synced_at).toBe(ago(20 * 60_000));
  });

  it("never moves it forward", async () => {
    const { client, db } = collection(ago(2 * HOUR));
    await lowerSyncedAtRemote(client, "c1", ago(HOUR), now);
    expect(db.tables.collections![0]!.last_synced_at).toBe(ago(2 * HOUR));
  });

  it("goes no further back than a day: a months-old browser demo saved into a new account never looks like an abandoned one", async () => {
    // The nightly purge empties accounts whose sync time is over 90 days old.
    const { client, db } = collection(ago(0));
    await lowerSyncedAtRemote(client, "c1", ago(100 * DAY), now);
    expect(db.tables.collections![0]!.last_synced_at).toBe(ago(DAY));
  });
});
