import { describe, expect, it } from "vitest";
import { initialLayout } from "./initial";
import { insertRecord } from "./insert";
import { buildIndex } from "./query";
import { restrictToSection, sectionKeyOf, sectionsOf } from "./sections";
import { sortRecords } from "./sort";
import { traverse } from "./traversal";
import { rec, shelf } from "./test-helpers";
import type { LayoutRecord, Placement, ShelfSpec, Slot, SortSettings } from "./types";

const byArtist: SortSettings = { levels: ["artist"], ignoreArticles: false };

function assertSectionInvariants(records: LayoutRecord[], placement: Placement, slots: Slot[], settings: SortSettings) {
  const index = buildIndex(records, placement, slots, settings);
  for (const s of slots) expect(index.bySlot.get(s.id)?.length ?? 0).toBeLessThanOrEqual(s.capacity);
  const sections = sectionsOf(slots);
  for (const key of [...sections, null]) {
    const own = slots.filter((s) => (s.section ?? null) === key);
    const ownIds = new Set(own.map((s) => s.id));
    const members = records.filter((r) => placement.has(r.id) && sectionKeyOf(r, sections) === key);
    // Every member is on its section's shelves…
    for (const r of members) expect(ownIds.has(placement.get(r.id)!)).toBe(true);
    // …and each section is contiguous on its own.
    let last = -1;
    for (const r of sortRecords(members, settings)) {
      const i = own.findIndex((s) => s.id === placement.get(r.id));
      expect(i).toBeGreaterThanOrEqual(last);
      last = i;
    }
  }
}

describe("sections pinned to shelves", () => {
  const shelves: ShelfSpec[] = [
    shelf({ key: "main", rows: 1, cols: 3, defaultCapacity: 10 }),
    shelf({ key: "tower", rows: 2, cols: 1, defaultCapacity: 10, sortIndex: 1, section: "genre:Jazz" }),
  ];
  const records: LayoutRecord[] = Array.from({ length: 36 }, (_, i) =>
    rec(`Artist ${String(i).padStart(2, "0")}`, { id: `s${i}`, genre: i % 3 === 0 ? "Jazz" : i % 3 === 1 ? "Rock" : "Pop" }),
  );

  it("puts jazz only in the jazz tower and everything else on the other shelves, sorted inside each", () => {
    const slots = traverse(shelves, "lp");
    const result = initialLayout(records, shelves, byArtist, 10);
    assertSectionInvariants(records, result.placement, slots, byArtist);
    const towerIds = new Set(slots.filter((s) => s.shelfKey === "tower").map((s) => s.id));
    for (const r of records) expect(towerIds.has(result.placement.get(r.id)!)).toBe(r.genre === "Jazz");
    expect(result.groups.lp.leftover).toEqual([]);
  });

  it("reports the records outside every section as having no shelf when no shelf is left for everything else", () => {
    const onlySections = [
      shelf({ key: "jazz", rows: 1, cols: 2, defaultCapacity: 10, section: "genre:Jazz" }),
      shelf({ key: "rock", rows: 1, cols: 1, defaultCapacity: 5, sortIndex: 1, section: "genre:Rock" }),
    ];
    const result = initialLayout(records, onlySections, byArtist, 0);
    const pop = records.filter((r) => r.genre === "Pop").map((r) => r.id);
    // Pop has nowhere to go; the Rock records past the shelf's 5 just don't fit.
    expect([...result.groups.lp.unshelved].sort()).toEqual([...pop].sort());
    expect(result.groups.lp.leftover).toHaveLength(pop.length + 12 - 5);
  });

  it("inserts a new record inside its own section", () => {
    const slots = traverse(shelves, "lp");
    const { placement } = initialLayout(records, shelves, byArtist, 10);
    const added = rec("Artist 05b", { id: "new", genre: "Jazz" });
    const state = restrictToSection(slots, records, added);
    const result = insertRecord({ ...state, placement, settings: byArtist }, added, "minimum");
    const towerIds = new Set(slots.filter((s) => s.shelfKey === "tower").map((s) => s.id));
    expect(towerIds.has(result.target!)).toBe(true);
    assertSectionInvariants([...records, added], result.placement, slots, byArtist);
  });
});
