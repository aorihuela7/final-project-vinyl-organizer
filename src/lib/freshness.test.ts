import { describe, expect, it } from "vitest";
import { FRESHNESS_MS } from "@/lib/config";
import { STORE_MAX_AGE_MS, freshEnoughToStore, isStale } from "./freshness";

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
