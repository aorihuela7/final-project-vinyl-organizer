import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, computeInitial, newFurniture, type ShelfConfig, type StoredRecord } from "./model";
import { needsRelayout, newSince, placeNewRecords, placeNewRecordsOnce } from "./place-new";

const lp = (id: string, artist: string) => ({ id, media: "vinyl", format_group: "lp", artist, title: "T", genre: "Rock" }) as unknown as StoredRecord;

/** One LP shelf of two compartments, `capacity` records each, no free space. */
function shelf(capacity: number): ShelfConfig {
  const f = newFurniture("kallax_4x4", 0, "lp");
  return {
    furniture: [
      {
        ...f,
        rows: 1,
        cols: 2,
        defaultCapacity: capacity,
        compartments: [0, 1].map((col) => ({ row: 0, col, status: "available" as const, capacity: null })),
      },
    ],
    settings: { ...DEFAULT_SETTINGS, slackPct: 0 },
  };
}

const placedSix = ["Abba", "Beck", "Cream", "Doors", "Eagles", "Free"].map((artist, i) => lp(`r${i}`, artist));

describe("placing what a sync brought", () => {
  it("says which records didn't fit, so a sync announces only the ones it brought", () => {
    const config = shelf(3);
    const { byPosition } = computeInitial(placedSix, config);
    // "Gene" has been off the shelf since it was added (no room); "Hendrix" is new from Discogs.
    const records = [...placedSix, lp("left", "Gene"), lp("new", "Hendrix")];
    expect(placeNewRecords(records, config, byPosition)).toMatchObject({ placed: 0, skipped: 2, skippedIds: ["left", "new"] });
    expect(placeNewRecords(records, config, byPosition, new Set(["new"]))).toMatchObject({ placed: 0, skipped: 1, skippedIds: ["new"] });
  });

  it("places every record off the map that fits, not only the new ones", () => {
    // "Gene" is off the map though there's room (the sync that brought it never got to place it); "Hendrix" is new.
    const config = shelf(4);
    const { byPosition } = computeInitial(placedSix, config);
    const result = placeNewRecords([...placedSix, lp("left", "Gene"), lp("new", "Hendrix")], config, byPosition);
    expect(result).toMatchObject({ placed: 2, skipped: 0, skippedIds: [] });
    expect(result.placement.has("left") && result.placement.has("new")).toBe(true);
  });

  it("with candidates, places only those (an Undo puts back what a sync placed meanwhile, nothing else)", () => {
    const config = shelf(4);
    const { byPosition } = computeInitial(placedSix, config);
    const records = [...placedSix, lp("left", "Gene"), lp("new", "Hendrix")];
    const result = placeNewRecords(records, config, byPosition, new Set(["new"]));
    expect(result).toMatchObject({ placed: 1, skipped: 0 });
    expect(result.placement.has("new")).toBe(true);
    expect(result.placement.has("left")).toBe(false);
  });

  it("tells the new records apart from the ones already there", () => {
    const records = [...placedSix, lp("new", "Hendrix")];
    expect([...newSince(records, new Set(placedSix.map((r) => r.id)))]).toEqual(["new"]);
  });
});

describe("placing what the boot found, read again", () => {
  const config = shelf(4);
  const { byPosition } = computeInitial(placedSix, config);
  const records = [...placedSix, lp("left", "Gene")];
  const known = { records, config, placement: byPosition, result: placeNewRecords(records, config, byPosition) };

  it("uses the boot's answer when the account read again is the same", () => {
    // Read again: equal copies, not the same objects.
    const again = structuredClone({ records, config, placement: byPosition });
    expect(placeNewRecordsOnce(again.records, again.config, again.placement, known)).toBe(known.result);
  });

  it("works it out again when anything it depends on changed meanwhile", () => {
    const fresh = (r: ReturnType<typeof placeNewRecords>) => {
      expect(r).not.toBe(known.result);
      return r;
    };
    // A record renamed on Discogs, another one gone, a record placed elsewhere, or smaller compartments.
    expect(fresh(placeNewRecordsOnce(records.map((r) => (r.id === "left" ? { ...r, artist: "Abe" } : r)), config, byPosition, known)).placed).toBe(1);
    expect(fresh(placeNewRecordsOnce(records.slice(1), config, byPosition, known)).placed).toBe(1);
    expect(fresh(placeNewRecordsOnce(records, config, new Map([...byPosition, ["left", [...byPosition.values()][0]!]]), known)).placed).toBe(0);
    expect(fresh(placeNewRecordsOnce(records, shelf(3), byPosition, known))).toMatchObject({ placed: 0, skipped: 1 });
  });
});

describe("when a sync lays the whole shelf out again", () => {
  const record = (i: number, genre: string) => ({ ...lp(`${genre}${i}`, `Artist ${String(i).padStart(3, "0")}`), genre }) as StoredRecord;
  /** One cube shelf of 4×4 for 80 records each. */
  const cubes = (section: string | null): ShelfConfig => ({ furniture: [{ ...newFurniture("kallax_4x4", 0, "lp"), section }], settings: DEFAULT_SETTINGS });

  it("does it when most records have no compartment and there's room for them (another collection imported)", () => {
    const config = cubes(null);
    const before = Array.from({ length: 40 }, (_, i) => record(i, "Rock"));
    const { byPosition } = computeInitial(before, config);
    const after = [...before, ...Array.from({ length: 300 }, (_, i) => record(100 + i, "Jazz"))];
    expect(needsRelayout(after, config, byPosition)).toBe(true);
  });

  it("never does it for records outside every section, which no layout places", () => {
    // A jazz shelf: 100 jazz LPs on it, and 300 rock LPs that have no shelf of their own.
    const config = cubes("genre:Jazz");
    const records = [...Array.from({ length: 100 }, (_, i) => record(i, "Jazz")), ...Array.from({ length: 300 }, (_, i) => record(i, "Rock"))];
    const { byPosition } = computeInitial(records, config);
    expect(byPosition.size).toBe(100);
    expect(needsRelayout(records, config, byPosition)).toBe(false);
  });
});
