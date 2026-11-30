/**
 * Placing records that have no compartment yet, after a sync, through the
 * minimum-move insertion (no full relayout). Every record off the map that
 * fits goes in; one that would push others off the shelf stays where it is.
 * After a sync only what it brought is announced when it doesn't fit: a record
 * already off the shelf for lack of room isn't announced again (the map's
 * banner says so).
 */
import {
  artistIdentity,
  collapseMoves,
  insertRecord,
  normalizeArtist,
  placesOf,
  restrictToSection,
  sectionKeyOf,
  sectionsOf,
  sortRecords,
  type LayoutRecord,
  type Move,
  type Placement,
  type Slot,
  type SortSettings,
} from "@/lib/layout";
import { buildViews, groupOf, offMapReasons, toLayoutRecord, toSortSettings, type ShelfConfig, type StoredRecord } from "./model";

export type PlacedNew = {
  placement: Placement;
  moves: Move[];
  /** Records that got a compartment. */
  placed: number;
  /** Records that didn't fit where they belong (they'd push others off the shelf). */
  skipped: number;
  /** Which records those are, so a sync announces only its own. */
  skippedIds: string[];
};

/**
 * Places records that have no compartment yet, skipping any that would push
 * others off the shelf. With `candidates`, only those records are tried (the
 * new ones a sync brought, and records taken off a shelf of the wrong format);
 * without it, every record off the map is.
 */
export function placeNewRecords(records: StoredRecord[], config: ShelfConfig, placement: Placement, candidates?: ReadonlySet<string>): PlacedNew {
  const views = buildViews(records, config, placement);
  const settings = toSortSettings(config.settings);
  let current = placement;
  const moves: Move[] = [];
  let placed = 0;
  const skippedIds: string[] = [];
  for (const view of views) {
    const unplaced = candidates ? view.unplaced.filter((r) => candidates.has(r.id)) : view.unplaced;
    if (unplaced.length === 0) continue;
    let group = records.filter((r) => groupOf(r) === view.media && current.has(r.id)).map(toLayoutRecord);
    let room = roomLeft(view.index.slots, group, current, settings);
    for (const r of sortRecords(unplaced.map(toLayoutRecord), settings)) {
      // Skipped at once when it surely doesn't fit: the same answer the insertion gives, without sorting the whole
      // group for each record (a collection that doesn't fit would otherwise pay that at every visit).
      if (!room.mayFit(r)) {
        skippedIds.push(r.id);
        continue;
      }
      const result = insertRecord({ ...restrictToSection(view.index.slots, group, r), placement: current, settings }, r, "minimum");
      if (result.overflow.length > 0 || !result.target) {
        skippedIds.push(r.id);
        continue;
      }
      current = result.placement;
      group = [...group, r];
      room = roomLeft(view.index.slots, group, current, settings);
      moves.push(...result.moves);
      placed++;
    }
  }
  return { placement: current, moves: collapseMoves(moves), placed, skipped: skippedIds.length, skippedIds };
}

/**
 * Whether a record may fit on its format group's shelves, as insertRecord
 * would find: false only when it surely pushes a record off the shelf.
 *
 * That's when its section has no compartment at all, or when its section's
 * free places (each compartment's capacity minus the places its section's
 * records take, never below 0) are fewer than the record takes and adding it
 * renames no artist. Then no compartment has room for it, so the insertion
 * only pushes forward, and a forward push that ends with every compartment
 * within its limit would need those free places: one record goes off the end.
 * Adding a record renames artists when it brings the other spelling of one
 * ("Beatles" next to "The Beatles"): those records are taken off and put back,
 * which this count doesn't follow, so such a record is always worked out. So
 * is one that already has a compartment entry (an old one, for a shelf that's
 * gone), which the insertion treats as new.
 */
function roomLeft(slots: readonly Slot[], group: readonly LayoutRecord[], placement: Placement, settings: SortSettings) {
  const sections = sectionsOf(slots);
  const sectionOf = (r: LayoutRecord) => (sections.length === 0 ? null : sectionKeyOf(r, sections));
  const sectionOfSlot = new Map(slots.map((s) => [s.id, s.section ?? null]));
  // The places each compartment's records take, counting only its own section's records (as the insertion does).
  const load = new Map<string, number>();
  for (const r of group) {
    const slotId = placement.get(r.id);
    const section = slotId === undefined ? undefined : sectionOfSlot.get(slotId);
    if (section === undefined || sectionOf(r) !== section) continue;
    load.set(slotId!, (load.get(slotId!) ?? 0) + placesOf(r, settings));
  }
  const free = new Map<string | null, number>();
  for (const s of slots) {
    const section = s.section ?? null;
    free.set(section, (free.get(section) ?? 0) + Math.max(0, s.capacity - (load.get(s.id) ?? 0)));
  }
  // The artist spellings in each section, read only when needed.
  const spellings = new Map<string | null, { names: Set<string>; identities: Set<string> }>();
  const spellingsOf = (section: string | null) => {
    let found = spellings.get(section);
    if (!found) {
      found = { names: new Set(), identities: new Set() };
      for (const r of group) {
        if (sectionOf(r) !== section) continue;
        found.names.add(normalizeArtist(r.artist, false));
        found.identities.add(artistIdentity(r.artist, settings.articles));
      }
      spellings.set(section, found);
    }
    return found;
  };
  /** No alias changes with "ignore articles" on (none are used), for a spelling the section has already, or for an artist new to it. */
  const renamesNoOne = (r: LayoutRecord, section: string | null) => {
    if (settings.ignoreArticles) return true;
    const { names, identities } = spellingsOf(section);
    return names.has(normalizeArtist(r.artist, false)) || !identities.has(artistIdentity(r.artist, settings.articles));
  };
  return {
    mayFit(r: LayoutRecord): boolean {
      const section = sectionOf(r);
      const left = free.get(section);
      if (left === undefined) return false;
      if (placement.has(r.id) || left >= placesOf(r, settings)) return true;
      return !renamesNoOne(r, section);
    },
  };
}

/** The records a sync brought: in the collection now, not in it before. */
export function newSince(records: readonly StoredRecord[], before: ReadonlySet<string>): Set<string> {
  return new Set(records.filter((r) => !before.has(r.id)).map((r) => r.id));
}

/** What placeNewRecords was given (without candidates), and what it answered. */
export type WorkedOut = { records: readonly StoredRecord[]; config: ShelfConfig; placement: Placement; result: PlacedNew };

/**
 * placeNewRecords' answer for this account, from `known` when that was worked
 * out on the same records, shelves, and placement (read again, e.g. right
 * after the boot), and worked out now otherwise. The answer depends only on
 * those, so it's the same either way.
 */
export function placeNewRecordsOnce(records: StoredRecord[], config: ShelfConfig, placement: Placement, known?: WorkedOut): PlacedNew {
  if (known && sameRecords(known.records, records) && samePlacement(known.placement, placement) && JSON.stringify(known.config) === JSON.stringify(config)) {
    return known.result;
  }
  return placeNewRecords(records, config, placement);
}

/** The same records in the same order, alike in everything the layout reads. */
function sameRecords(a: readonly StoredRecord[], b: readonly StoredRecord[]): boolean {
  return a.length === b.length && a.every((r, i) => JSON.stringify(toLayoutRecord(r)) === JSON.stringify(toLayoutRecord(b[i]!)));
}

function samePlacement(a: Placement, b: Placement): boolean {
  if (a.size !== b.size) return false;
  for (const [id, slot] of a) if (b.get(id) !== slot) return false;
  return true;
}

/**
 * True when most records have no compartment and there's room for them, e.g.
 * after switching from the demo to your own collection: the shelf is laid out
 * again instead of placing them one by one. A collection that simply doesn't
 * fit never triggers it, and neither do records that have no place on these
 * shelves whatever the layout (outside every section of their format): only
 * records off the map for lack of room count.
 */
export function needsRelayout(records: StoredRecord[], config: ShelfConfig, placement: Placement): boolean {
  const views = buildViews(records, config, placement);
  const reasonOf = offMapReasons(views);
  const unplaced = views.reduce((n, v) => n + v.unplaced.filter((r) => reasonOf(r)?.kind === "noRoom").length, 0);
  const placed = views.reduce((n, v) => n + v.index.sorted.length, 0);
  const capacity = views.reduce((n, v) => n + v.index.slots.reduce((c, s) => c + s.capacity, 0), 0);
  return unplaced > 50 && unplaced > placed && capacity - placed >= unplaced / 2;
}
