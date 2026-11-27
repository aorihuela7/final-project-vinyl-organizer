/**
 * Placing records that have no compartment yet, after a sync, through the
 * minimum-move insertion (no full relayout). Only records that are really new
 * are tried: a record that was already off the shelf because it doesn't fit
 * stays where it is, and isn't announced again (the map's banner says so).
 */
import { collapseMoves, insertRecord, restrictToSection, sortRecords, type Move, type Placement } from "@/lib/layout";
import { buildViews, groupOf, toLayoutRecord, toSortSettings, type ShelfConfig, type StoredRecord } from "./model";

export type PlacedNew = {
  placement: Placement;
  moves: Move[];
  /** Records that got a compartment. */
  placed: number;
  /** New records that didn't fit where they belong (they'd push others off the shelf). */
  skipped: number;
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
  let skipped = 0;
  for (const view of views) {
    const unplaced = candidates ? view.unplaced.filter((r) => candidates.has(r.id)) : view.unplaced;
    if (unplaced.length === 0) continue;
    let group = records.filter((r) => groupOf(r) === view.media && current.has(r.id)).map(toLayoutRecord);
    for (const r of sortRecords(unplaced.map(toLayoutRecord), settings)) {
      const result = insertRecord({ ...restrictToSection(view.index.slots, group, r), placement: current, settings }, r, "minimum");
      if (result.overflow.length > 0 || !result.target) {
        skipped++;
        continue;
      }
      current = result.placement;
      group = [...group, r];
      moves.push(...result.moves);
      placed++;
    }
  }
  return { placement: current, moves: collapseMoves(moves), placed, skipped };
}

/** The records a sync brought: in the collection now, not in it before. */
export function newSince(records: readonly StoredRecord[], before: ReadonlySet<string>): Set<string> {
  return new Set(records.filter((r) => !before.has(r.id)).map((r) => r.id));
}
