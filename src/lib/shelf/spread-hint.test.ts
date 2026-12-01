import { describe, expect, it } from "vitest";
import { buildIndex, traverse, type Placement, type SortSettings } from "@/lib/layout";
import { numbered, shelf } from "@/lib/layout/test-helpers";
import { SPREAD_HINT_AFTER, suggestSpreading } from "./spread-hint";
import type { MediaView } from "./model";

const settings: SortSettings = { levels: ["artist"], ignoreArticles: false };

/** An LP shelf of four compartments of `capacity`, with `n` records piled into the first one (as adding one by one does). */
function pile(n: number, capacity: number): MediaView[] {
  const slots = traverse([shelf({ rows: 1, cols: 4, defaultCapacity: capacity })], "lp");
  const records = numbered(n);
  const placement: Placement = new Map(records.map((r) => [r.id, slots[0]!.id]));
  return [{ media: "lp", index: buildIndex(records, placement, slots, settings), unplaced: [] }];
}

describe("when the map suggests spreading records added one by one", () => {
  it("not for an empty collection, or a few records in a roomy compartment", () => {
    expect(suggestSpreading(0, pile(0, 80), settings)).toBe(false);
    expect(suggestSpreading(6, pile(6, 80), settings)).toBe(false);
  });

  it("once a compartment is full", () => {
    expect(suggestSpreading(5, pile(5, 5), settings)).toBe(true);
    expect(suggestSpreading(4, pile(4, 5), settings)).toBe(false);
  });

  it("after about 20 records, even with room left", () => {
    expect(suggestSpreading(SPREAD_HINT_AFTER - 1, pile(SPREAD_HINT_AFTER - 1, 80), settings)).toBe(false);
    expect(suggestSpreading(SPREAD_HINT_AFTER, pile(SPREAD_HINT_AFTER, 80), settings)).toBe(true);
  });
});
