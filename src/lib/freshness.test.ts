import { describe, expect, it } from "vitest";
import { FRESHNESS_MS } from "@/lib/config";
import { isStale } from "./freshness";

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
