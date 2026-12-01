import { describe, expect, it } from "vitest";
import { initialLayout } from "./initial";
import { DEFAULT_ARTICLES } from "./normalize";
import { buildIndex, type ShelfIndex } from "./query";
import { sectionSlots, sectionsOf } from "./sections";
import { aliasesFor, compareKeys, sortKeyOf, type ArtistAliases, type SortKey } from "./sort";
import { shelf } from "./test-helpers";
import { traverse } from "./traversal";
import { SHELF_MEDIA, type LayoutRecord, type Placement, type ShelfSpec, type Slot, type SortSettings } from "./types";

/** buildIndex as it was before each record's compartment and key were looked up once: the reference. */
function buildIndexBefore(
  records: readonly LayoutRecord[],
  placement: Placement,
  slots: Slot[],
  settings: SortSettings,
  aliases: ArtistAliases | undefined = aliasesFor(records, settings),
): ShelfIndex {
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const keys = new Map<string, SortKey>();
  const placed: LayoutRecord[] = [];
  for (const r of records) {
    const slotId = placement.get(r.id);
    if (slotId && slotById.has(slotId)) {
      placed.push(r);
      keys.set(r.id, sortKeyOf(r, settings, aliases));
    }
  }
  placed.sort((a, b) => {
    const sa = slotById.get(placement.get(a.id)!)!.index;
    const sb = slotById.get(placement.get(b.id)!)!.index;
    return sa - sb || compareKeys(keys.get(a.id)!, keys.get(b.id)!, settings.levels);
  });
  const bySlot = new Map<string, LayoutRecord[]>();
  const positionOf = new Map<string, number>();
  const slotOf = new Map<string, Slot>();
  placed.forEach((r, i) => {
    const slot = slotById.get(placement.get(r.id)!)!;
    positionOf.set(r.id, i);
    slotOf.set(r.id, slot);
    const list = bySlot.get(slot.id);
    if (list) list.push(r);
    else bySlot.set(slot.id, [r]);
  });
  return { slots, slotById, sorted: placed, keys, bySlot, positionOf, slotOf, thicknessByFormat: !!settings.thicknessByFormat };
}

/** Mulberry32: the same seed gives the same shelves. */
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
const ARTISTS = ["The Beatles", "Beatles", "the beatles", "Beatles (2)", "Björk", "Bjork", "Los Lobos", "Lobos", "El Mató", "Mató", "Nirvana (2)", "Nirvana", "2Pac", '"Weird Al" Yankovic', "ABBA", "Abba", "The The", "L'Impératrice", "Impératrice", "Die Ärzte", "Ärzte"];
const TITLES = ["Abbey Road", "Vol 2", "Vol 10", "The Album", "Live", "El León", "León"];
const LEVELS: SortSettings["levels"][] = [["artist"], ["genre", "artist"], ["year"], ["label", "title"], ["title"], ["artist", "year", "title"]];

function randomCase(seed: number) {
  const random = rng(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  const records: LayoutRecord[] = Array.from({ length: 10 + Math.floor(random() * 150) }, (_, i) => ({
    // Ids out of order, so the last tiebreaker matters.
    id: `r${Math.floor(random() * 1e6)}-${i}`,
    artist: random() < 0.7 ? pick(ARTISTS) : `Artist ${Math.floor(random() * 30)}`,
    title: random() < 0.6 ? pick(TITLES) : `Title ${Math.floor(random() * 40)}`,
    year: random() < 0.2 ? null : 1960 + Math.floor(random() * 60),
    label: random() < 0.2 ? null : `Label ${Math.floor(random() * 5)}`,
    genre: pick(["Rock", "Jazz", "Electronic", null]),
    media: pick(["lp", "lp", "lp", "single", "cd"] as const),
    ...(random() < 0.3 ? { weight: 1 + Math.floor(random() * 4) } : {}),
  }));
  const shelves: ShelfSpec[] = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i) =>
    shelf({
      key: `s${i}`,
      sortIndex: i,
      media: i === 0 ? "lp" : pick(SHELF_MEDIA),
      rows: 1 + Math.floor(random() * 3),
      cols: 1 + Math.floor(random() * 4),
      traversal: random() < 0.5 ? "rows" : "columns",
      defaultCapacity: 2 + Math.floor(random() * 12),
      section: random() < 0.3 ? pick(["genre:Jazz", "genre:Rock"]) : null,
    }),
  );
  const settings: SortSettings = {
    levels: pick(LEVELS),
    ignoreArticles: random() < 0.4,
    thicknessByFormat: random() < 0.4,
    ...(random() < 0.2 ? { articles: [...DEFAULT_ARTICLES, "Die"] } : {}),
  };
  const placement: Placement = new Map(initialLayout(records, shelves, settings, Math.floor(random() * 30)).placement);
  // Any placement at all: records moved anywhere (an overfull compartment, a range out of order), old entries, records off the map.
  const allSlots = SHELF_MEDIA.flatMap((m) => traverse(shelves, m));
  for (const r of records) {
    const roll = random();
    if (roll < 0.1 && allSlots.length > 0) placement.set(r.id, pick(allSlots).id);
    else if (roll < 0.13) placement.set(r.id, "9:9:9");
    else if (roll < 0.16) placement.delete(r.id);
  }
  return { records, shelves, settings, placement, random };
}

/** Everything an index says, in plain values. */
function plain(index: ShelfIndex) {
  return {
    slots: index.slots.map((s) => s.id),
    slotById: [...index.slotById.keys()],
    sorted: index.sorted.map((r) => r.id),
    keys: [...index.keys].sort(([a], [b]) => (a < b ? -1 : 1)),
    bySlot: [...index.bySlot].map(([slot, list]) => [slot, list.map((r) => r.id)]),
    positionOf: [...index.positionOf],
    slotOf: [...index.slotOf].map(([id, slot]) => [id, slot.id, slot.index]),
    thicknessByFormat: index.thicknessByFormat,
  };
}

describe("the index of a shelf, with each record's compartment and key looked up once", () => {
  it("is exactly the index it was before, on random shelves, for every format group and section", () => {
    let compared = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { records, shelves, settings, placement, random } = randomCase(seed);
      for (const media of SHELF_MEDIA) {
        const slots = traverse(shelves, media);
        const group = records.filter((r) => r.media === media);
        // The whole group, each section on its own (re-indexed, as the insertion uses them), and with aliases given.
        const cases: Array<[Slot[], LayoutRecord[]]> = [[slots, group], ...[...sectionsOf(slots), null].map((s): [Slot[], LayoutRecord[]] => [sectionSlots(slots, s), group])];
        for (const [caseSlots, caseRecords] of cases) {
          const aliases = random() < 0.5 ? aliasesFor(records, settings) : undefined;
          const given = aliases === undefined ? [] : [aliases];
          expect(plain(buildIndex(caseRecords, placement, caseSlots, settings, ...given)), `seed ${seed} ${media}`).toEqual(
            plain(buildIndexBefore(caseRecords, placement, caseSlots, settings, ...given)),
          );
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(900);
  });
});
