import { describe, expect, it } from "vitest";
import { planSync, resumable, sameCollection, syncInput } from "./sync";

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-11-27T16:06:00Z").getTime();
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();

const demo = { id: "c1", source: "demo", discogs_username: "aorihuelar", last_synced_at: ago(6.1) };
const scratch = { id: "c1", source: "discogs", discogs_username: "aorihuelam", last_synced_at: ago(4) };

describe("what a background sync updates", () => {
  it("syncs a collection by its source", () => {
    expect(syncInput(demo)).toEqual({ source: "demo" });
    expect(syncInput({ source: "discogs", discogs_username: "Alice" })).toEqual({ source: "discogs", username: "Alice" });
  });

  it("tells collections apart by row, source, and username, in any case", () => {
    expect(sameCollection(demo, { ...demo, last_synced_at: ago(1) })).toBe(true);
    expect(sameCollection({ ...scratch, discogs_username: "AORIHUELAM" }, scratch)).toBe(true);
    expect(sameCollection(demo, scratch)).toBe(false);
    expect(sameCollection(demo, { ...demo, id: "c2" })).toBe(false);
    expect(sameCollection(null, null)).toBe(true);
    expect(sameCollection(demo, null)).toBe(false);
  });

  it("syncs the collection on screen when it's still the account's and over six hours old", () => {
    expect(planSync({ collection: demo, activeJob: null }, demo, { force: false, now: NOW })).toEqual({ reload: false, input: { source: "demo" } });
  });

  it("never syncs the collection a tab remembers once another tab replaced it: it shows the account's instead", () => {
    // Replaced four hours ago, so the new one is fresh: nothing to sync.
    expect(planSync({ collection: scratch, activeJob: null }, demo, { force: false, now: NOW })).toEqual({ reload: true, input: null });
    // Replaced over six hours ago: the new one is synced, never the old one.
    const old = { ...scratch, last_synced_at: ago(7) };
    expect(planSync({ collection: old, activeJob: null }, demo, { force: false, now: NOW })).toEqual({
      reload: true,
      input: { source: "discogs", username: "aorihuelam" },
    });
  });

  it("shows the collection again when another tab synced it since, without syncing it again", () => {
    expect(planSync({ collection: { ...demo, last_synced_at: ago(0.2) }, activeJob: null }, demo, { force: false, now: NOW })).toEqual({ reload: true, input: null });
  });

  it("leaves a replacement underway elsewhere alone", () => {
    const replacing = { source: "discogs", discogs_username: "alice" };
    expect(planSync({ collection: demo, activeJob: replacing }, demo, { force: true, now: NOW }).input).toBeNull();
    // Another tab's sync of the same collection: asking again returns that same job.
    expect(planSync({ collection: demo, activeJob: { source: "demo", discogs_username: "aorihuelar" } }, demo, { force: false, now: NOW }).input).toEqual({ source: "demo" });
  });

  it("syncs a fresh collection only when asked to (“Update now”)", () => {
    const fresh = { ...demo, last_synced_at: ago(1) };
    expect(planSync({ collection: fresh, activeJob: null }, fresh, { force: false, now: NOW }).input).toBeNull();
    expect(planSync({ collection: fresh, activeJob: null }, fresh, { force: true, now: NOW }).input).toEqual({ source: "demo" });
  });

  it("has nothing to sync once the account has no collection", () => {
    expect(planSync({ collection: null, activeJob: null }, demo, { force: true, now: NOW })).toEqual({ reload: true, input: null });
  });
});

describe("an import left running", () => {
  it("is picked up where it stopped within five hours of its start, and not after", () => {
    expect(resumable({ created_at: ago(0) }, NOW)).toBe(true);
    expect(resumable({ created_at: ago(5) }, NOW)).toBe(true);
    expect(resumable({ created_at: ago(5.01) }, NOW)).toBe(false);
    expect(resumable({ created_at: ago(30 * 24) }, NOW)).toBe(false);
  });

  it("isn't picked up when its start can't be read", () => {
    expect(resumable({ created_at: "" }, NOW)).toBe(false);
    expect(resumable({ created_at: "yesterday" }, NOW)).toBe(false);
  });
});
