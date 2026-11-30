import { describe, expect, it } from "vitest";
import { FRESHNESS_MS } from "@/lib/config";
import { AUTO_RETRY_MAX_MS, STORE_MAX_AGE_MS, autoRetryDelay, createAutoRetry, freshEnoughToStore, isStale, loweredSyncTime, oldestFetch, syncStamp } from "./freshness";

describe("the six-hour rule", () => {
  const fetched = "2026-12-01T12:00:00.000Z";
  const at = new Date(fetched).getTime();

  it("lets data be shown for six hours, and not a moment longer", () => {
    expect(isStale(fetched, at + FRESHNESS_MS - 1)).toBe(false);
    expect(isStale(fetched, at + FRESHNESS_MS)).toBe(false);
    expect(isStale(fetched, at + FRESHNESS_MS + 1)).toBe(true);
  });

  it("treats a missing or unreadable time as too old", () => {
    expect(isStale(null)).toBe(true);
    expect(isStale(undefined)).toBe(true);
    expect(isStale("not a date")).toBe(true);
  });
});

describe("a release copy fresh enough to store", () => {
  const fetched = "2026-12-01T12:00:00.000Z";
  const at = new Date(fetched).getTime();

  it("stores a copy fetched minutes ago, not one the server cached hours ago for a card", () => {
    expect(freshEnoughToStore(fetched, at + 1000)).toBe(true);
    expect(freshEnoughToStore(fetched, at + STORE_MAX_AGE_MS)).toBe(true);
    expect(freshEnoughToStore(fetched, at + STORE_MAX_AGE_MS + 1)).toBe(false);
    expect(freshEnoughToStore(fetched, at + 3 * 60 * 60 * 1000)).toBe(false);
  });

  it("doesn't trust a missing, unreadable, or future time", () => {
    expect(freshEnoughToStore(null, at)).toBe(false);
    expect(freshEnoughToStore("soon", at)).toBe(false);
    expect(freshEnoughToStore(fetched, at - 5 * 60 * 1000)).toBe(false);
  });
});

describe("updating again by itself after a failure", () => {
  const MIN = 60 * 1000;

  it("waits a minute, then twice as long after each failure in a row, never more than half an hour", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 12].map(autoRetryDelay)).toEqual([0, MIN, 2 * MIN, 4 * MIN, 8 * MIN, 16 * MIN, 30 * MIN, AUTO_RETRY_MAX_MS]);
  });

  it("is due at once, waits after failures, and starts over once an update goes through", () => {
    const retry = createAutoRetry();
    expect(retry.due(0)).toBe(true);
    retry.failed(0);
    expect(retry.due(MIN - 1)).toBe(false);
    expect(retry.due(MIN)).toBe(true);
    retry.failed(MIN);
    expect(retry.due(2 * MIN)).toBe(false);
    expect(retry.due(3 * MIN)).toBe(true);
    expect(retry.failures).toBe(2);
    retry.reset();
    expect(retry.due(3 * MIN)).toBe(true);
    retry.failed(3 * MIN);
    expect(retry.due(4 * MIN)).toBe(true);
  });
});

describe("a copy fetched at different moments", () => {
  it("is as fresh as its oldest part, and a part of unknown age counts as the copy's previous time", () => {
    const previous = "2026-12-01T06:00:00.000Z";
    expect(oldestFetch(["2026-12-01T12:00:00.000Z", "2026-12-01T09:30:00.000Z", "2026-12-01T11:00:00.000Z"], previous)).toBe("2026-12-01T09:30:00.000Z");
    expect(oldestFetch(["2026-12-01T12:00:00.000Z", null], previous)).toBe(previous);
    expect(oldestFetch(["2026-12-01T12:00:00.000Z", "soon"], previous)).toBe(previous);
    expect(oldestFetch([], previous)).toBe(previous);
  });
});

describe("a collection's sync time", () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const now = new Date("2026-11-30T10:00:00.000Z").getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it("says when its oldest Discogs data was fetched, never later than now", () => {
    expect(syncStamp(now - 2 * HOUR, now)).toBe(ago(2 * HOUR));
    expect(syncStamp(now + HOUR, now)).toBe(ago(0));
    expect(syncStamp(NaN, now)).toBe(ago(0));
  });

  it("goes no further back than a day, so the purge of inactive accounts never takes an active one for abandoned", () => {
    // A record added by hand 100 days ago that Discogs has refused since: the account still synced just now.
    expect(syncStamp(now - 100 * DAY, now)).toBe(ago(DAY));
    expect(syncStamp(now - DAY - 1, now)).toBe(ago(DAY));
    // Still over six hours old: the data it stands for is stale all the same.
    expect(isStale(syncStamp(now - 100 * DAY, now), now)).toBe(true);
  });

  it("is brought back by a record kept from an older copy, never moved forward, and never further back than a day", () => {
    expect(loweredSyncTime(ago(0), ago(5 * 60_000), now)).toBe(ago(5 * 60_000));
    expect(loweredSyncTime(ago(HOUR), ago(5 * 60_000), now)).toBeNull();
    expect(loweredSyncTime(ago(0), ago(100 * DAY), now)).toBe(ago(DAY));
    // Already a day old or more: nothing to bring back.
    expect(loweredSyncTime(ago(2 * DAY), ago(100 * DAY), now)).toBeNull();
    // Never synced: nothing to bring back.
    expect(loweredSyncTime(null, ago(HOUR), now)).toBeNull();
  });
});
