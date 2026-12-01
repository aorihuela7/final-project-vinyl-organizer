import { describe, expect, it, vi } from "vitest";
import type { Placement } from "@/lib/layout";
import { DEFAULT_SETTINGS, buildViews, computeInitial, groupOf, newFurniture, toLayoutRecord, toSortSettings, type FurnitureConfig, type ShelfConfig, type StoredRecord } from "./model";

// Counts the insertions worked out, to see that records which surely don't fit skip them.
vi.mock("@/lib/layout", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/layout")>();
  return { ...real, insertRecord: vi.fn(real.insertRecord) };
});
const layout = await import("@/lib/layout");
const { placeNewRecords } = await import("./place-new");
const insertions = vi.mocked(layout.insertRecord);

/** placeNewRecords as it was before records that surely don't fit were skipped at once: the reference. */
function placeNewRecordsBefore(records: StoredRecord[], config: ShelfConfig, placement: Placement, candidates?: ReadonlySet<string>) {
  const views = buildViews(records, config, placement);
  const settings = toSortSettings(config.settings);
  let current = placement;
  const moves: ReturnType<typeof layout.insertRecord>["moves"] = [];
  let placed = 0;
  const skippedIds: string[] = [];
  for (const view of views) {
    const unplaced = candidates ? view.unplaced.filter((r) => candidates.has(r.id)) : view.unplaced;
    if (unplaced.length === 0) continue;
    let group = records.filter((r) => groupOf(r) === view.media && current.has(r.id)).map(toLayoutRecord);
    for (const r of layout.sortRecords(unplaced.map(toLayoutRecord), settings)) {
      const result = layout.insertRecord({ ...layout.restrictToSection(view.index.slots, group, r), placement: current, settings }, r, "minimum");
      if (result.overflow.length > 0 || !result.target) {
        skippedIds.push(r.id);
        continue;
      }
      current = result.placement;
      group = [...group, r];
      moves.push(...result.moves);
      placed++;
    }
  }
  return { placement: current, moves: layout.collapseMoves(moves), placed, skipped: skippedIds.length, skippedIds };
}

/** Mulberry32: the same seed gives the same collection. */
function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Spellings that sort together or apart: articles, the Discogs suffix, accents, case, leading punctuation.
const ARTISTS = [
  "The Beatles",
  "Beatles",
  "the beatles",
  "Beatles (2)",
  "Björk",
  "Bjork",
  "Los Lobos",
  "Lobos",
  "A Tribe Called Quest",
  "Tribe Called Quest",
  "Nirvana (2)",
  "Nirvana",
  "2Pac",
  '"Weird Al" Yankovic',
  "Miles Davis",
  "ABBA",
  "Abba",
  "The The",
  "Le Tigre",
  "Tigre",
  "L'Impératrice",
  "Impératrice",
  "Zappa",
  "Café Tacvba",
];
const GENRES = ["Rock", "Jazz", "Electronic", "Hip Hop", null];
const TITLES = ["Abbey Road", "Vol 2", "Vol 10", "The Album", "Greatest Hits", "Live", "Debut", "El León"];
const LEVELS: Array<ShelfConfig["settings"]["sortLevels"]> = [["artist"], ["genre", "artist"], ["year"], ["label", "title"], ["title"], ["artist", "year", "title"]];

function randomCollection(random: () => number, n: number): StoredRecord[] {
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  return Array.from({ length: n }, (_, i) => {
    const roll = random();
    const format_group = roll < 0.7 ? "lp" : roll < 0.85 ? "single" : roll < 0.97 ? "cd" : "other";
    return {
      id: `r${String(i).padStart(4, "0")}`,
      artist: random() < 0.6 ? pick(ARTISTS) : `Artist ${Math.floor(random() * 40)}`,
      title: random() < 0.5 ? pick(TITLES) : `Title ${Math.floor(random() * 60)}`,
      year: random() < 0.15 ? null : 1960 + Math.floor(random() * 60),
      label: random() < 0.2 ? null : `Label ${Math.floor(random() * 8)}`,
      genre: pick(GENRES),
      media: format_group === "cd" ? "cd" : format_group === "other" ? "other" : "vinyl",
      format_group,
      // Mostly one disc; doubles and box sets count with thickness by format.
      format_qty: random() < 0.75 ? 1 : 2 + Math.floor(random() * 3),
      origin: random() < 0.1 ? "added" : "import",
    } as unknown as StoredRecord;
  });
}

function randomConfig(random: () => number): ShelfConfig {
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  const count = 1 + Math.floor(random() * 3);
  const furniture: FurnitureConfig[] = Array.from({ length: count }, (_, i) => {
    const media = i === 0 ? "lp" : pick(["lp", "lp", "single", "cd"] as const);
    const rows = 1 + Math.floor(random() * 3);
    const cols = 1 + Math.floor(random() * 4);
    const compartments = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const roll = random();
        compartments.push({ row, col, status: roll < 0.1 ? ("blocked" as const) : ("available" as const), capacity: roll > 0.8 ? 1 + Math.floor(random() * 10) : null });
      }
    }
    return {
      ...newFurniture("kallax_4x4", i, media),
      rows,
      cols,
      traversal: random() < 0.5 ? "rows" : "columns",
      defaultCapacity: 2 + Math.floor(random() * 10),
      compartments,
      // Sometimes a section: jazz on its own shelf, or every shelf with one (records outside them have no room).
      section: random() < 0.25 ? pick(["genre:Jazz", "genre:Rock", "genre:jazz"]) : null,
    };
  });
  return {
    furniture,
    settings: { ...DEFAULT_SETTINGS, sortLevels: pick(LEVELS), ignoreArticles: random() < 0.3, thicknessByFormat: random() < 0.4, slackPct: Math.floor(random() * 30) },
  };
}

/** A shelf as it may be found: laid out, then records off the map, old entries, and compartments made smaller. */
function randomCase(seed: number) {
  const random = rng(seed);
  const records = randomCollection(random, 20 + Math.floor(random() * 120));
  const config = randomConfig(random);
  const before = records.filter(() => random() < 0.7);
  const placement: Placement = new Map(computeInitial(before, config).byPosition);
  // Some placed records lose their compartment (a sync that never placed them).
  for (const id of [...placement.keys()]) if (random() < 0.05) placement.delete(id);
  // An entry for a compartment that's gone.
  if (random() < 0.2 && records.length > 0) placement.set(records[Math.floor(random() * records.length)]!.id, "9:9:9");
  // Smaller compartments than the layout used: some end up over capacity (as a calibration leaves them).
  const shrunk: ShelfConfig =
    random() < 0.3
      ? {
          ...config,
          furniture: config.furniture.map((f) => ({ ...f, compartments: f.compartments.map((c) => (random() < 0.3 ? { ...c, capacity: Math.max(1, Math.floor(random() * 4)) } : c)) })),
        }
      : config;
  const candidates = random() < 0.3 ? new Set(records.filter(() => random() < 0.5).map((r) => r.id)) : undefined;
  return { records, config: shrunk, placement, candidates };
}

const comparable = (r: ReturnType<typeof placeNewRecordsBefore>) => ({ ...r, placement: [...r.placement].sort(([a], [b]) => (a < b ? -1 : 1)) });

describe("placing records off the map, skipping at once those that surely don't fit", () => {
  it("gives exactly the same result as working out every insertion, on random shelves", () => {
    let workedBefore = 0;
    let workedNow = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const { records, config, placement, candidates } = randomCase(seed);
      insertions.mockClear();
      const expected = placeNewRecordsBefore(records, config, placement, candidates);
      workedBefore += insertions.mock.calls.length;
      insertions.mockClear();
      const actual = placeNewRecords(records, config, placement, candidates);
      workedNow += insertions.mock.calls.length;
      expect(comparable(actual), `seed ${seed}`).toEqual(comparable(expected));
    }
    // The random shelves often leave records over: most of those insertions aren't worked out anymore.
    expect(workedNow).toBeLessThan(workedBefore / 2);
  });

  it("works out no insertion for a collection that doesn't fit", () => {
    const lp = (i: number) => ({ id: `r${i}`, media: "vinyl", format_group: "lp", artist: `Artist ${String(i).padStart(3, "0")}`, title: "T", genre: "Rock" }) as unknown as StoredRecord;
    // One cube for 10, with no free space: 10 records fit, 30 don't.
    const config: ShelfConfig = { furniture: [{ ...newFurniture("kallax_4x4", 0, "lp"), rows: 1, cols: 1, defaultCapacity: 10, compartments: [] }], settings: { ...DEFAULT_SETTINGS, slackPct: 0 } };
    const records = Array.from({ length: 40 }, (_, i) => lp(i));
    const { byPosition } = computeInitial(records, config);
    expect(byPosition.size).toBe(10);
    insertions.mockClear();
    expect(placeNewRecords(records, config, byPosition)).toMatchObject({ placed: 0, skipped: 30, moves: [] });
    expect(insertions).not.toHaveBeenCalled();
  });

  it("still works out a record that brings the other spelling of an artist, which can move records around", () => {
    const lp = (id: string, artist: string, discs = 1) => ({ id, media: "vinyl", format_group: "lp", format_qty: discs, artist, title: "T", genre: "Rock" }) as unknown as StoredRecord;
    const config: ShelfConfig = { furniture: [{ ...newFurniture("kallax_4x4", 0, "lp"), rows: 1, cols: 1, defaultCapacity: 2, compartments: [] }], settings: { ...DEFAULT_SETTINGS, slackPct: 0, thicknessByFormat: true } };
    const placed = [lp("a", "The Beatles"), lp("b", "Zappa")];
    const { byPosition } = computeInitial(placed, config);
    insertions.mockClear();
    const result = placeNewRecords([...placed, lp("new", "Beatles")], config, byPosition);
    expect(insertions).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ placed: 0, skippedIds: ["new"] });
  });
});
