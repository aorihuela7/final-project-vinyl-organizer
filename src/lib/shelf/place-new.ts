/**
 * Placing records that have no compartment yet, after a sync, through the
 * minimum-move insertion (no full relayout). Every record off the map that
 * fits goes in; one that would push others off the shelf stays where it is.
 * After a sync only what it brought is announced when it doesn't fit: a record
 * already off the shelf for lack of room isn't announced again (the map's
 * banner says so).
 */
import { collapseMoves, insertRecord, restrictToSection, sortRecords, type Move, type Placement } from "@/lib/layout";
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
    for (const r of sortRecords(unplaced.map(toLayoutRecord), settings)) {
      const result = insertRecord({ ...restrictToSection(view.index.slots, group, r), placement: current, settings }, r, "minimum");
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
  return { placement: current, moves: collapseMoves(moves), placed, skipped: skippedIds.length, skippedIds };
}

/** The records a sync brought: in the collection now, not in it before. */
export function newSince(records: readonly StoredRecord[], before: ReadonlySet<string>): Set<string> {
  return new Set(records.filter((r) => !before.has(r.id)).map((r) => r.id));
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
