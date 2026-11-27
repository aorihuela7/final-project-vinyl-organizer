/**
 * Reading the stored state: which records are in each compartment, in order,
 * where one record is ("40% from the left"), and its neighbors.
 */
import { aliasesFor, compareKeys, sortKeyOf, type ArtistAliases, type SortKey } from "./sort";
import { placesOf, type LayoutRecord, type Placement, type Slot, type SortSettings } from "./types";

export type ShelfIndex = {
  slots: Slot[];
  slotById: Map<string, Slot>;
  /** Placed records of this group in global order (slot order, then sort key). */
  sorted: LayoutRecord[];
  keys: Map<string, SortKey>;
  bySlot: Map<string, LayoutRecord[]>;
  positionOf: Map<string, number>;
  slotOf: Map<string, Slot>;
  /** Thickness by format: a record takes as many places as its discs (positions count places). */
  thicknessByFormat: boolean;
};

/**
 * Orders by compartment first and by sort key inside each compartment. With
 * contiguity this equals the plain sort order; after a calibration that left
 * a compartment overfull it still reflects the physical shelf.
 */
export function buildIndex(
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

/**
 * Position within the compartment, from 0 (left) to 1 (right), on the scale
 * the compartment drawing uses, so the words and the drawing agree: the middle
 * of the record's place, (index + 0.5) / max(total, capacity). Each record is
 * drawn one place of the capacity wide, packed from the left wall, so record
 * 6 of 6 in a cube for 80 is about 7% in, not 92%. In a compartment holding
 * more than its capacity the drawing squeezes, and it's (index + 0.5) / total.
 * With thickness by format, index and total count places (a double album takes 2).
 */
export function positionInCompartment(index: number, total: number, capacity: number): number {
  const scale = Math.max(total, capacity);
  return scale > 0 ? (index + 0.5) / scale : 0;
}

export type Neighbor = { record: LayoutRecord; slot: Slot };

export type Location = {
  record: LayoutRecord;
  slot: Slot;
  indexInSlot: number;
  totalInSlot: number;
  /** How far in from the left wall, 0 to 1, as the compartment drawing shows it (positionInCompartment). */
  fraction: number;
  /** Up to two records before, in global order (the nearest last). */
  before: Neighbor[];
  /** Up to two records after, in global order (the nearest first). */
  after: Neighbor[];
};

export function locate(index: ShelfIndex, recordId: string, neighbors = 2): Location | null {
  const position = index.positionOf.get(recordId);
  if (position === undefined) return null;
  const record = index.sorted[position]!;
  const slot = index.slotOf.get(recordId)!;
  const inSlot = index.bySlot.get(slot.id)!;
  const indexInSlot = inSlot.indexOf(record);
  const toNeighbor = (r: LayoutRecord): Neighbor => ({ record: r, slot: index.slotOf.get(r.id)! });
  // In places, as the drawing counts them: the places before this record, its own, and the whole compartment's.
  const places = (r: LayoutRecord) => placesOf(r, index);
  const before = inSlot.slice(0, indexInSlot).reduce((n, r) => n + places(r), 0);
  const total = inSlot.reduce((n, r) => n + places(r), 0);
  return {
    record,
    slot,
    indexInSlot,
    totalInSlot: inSlot.length,
    // The middle of its places: after two records of one disc, a double album spans places 2 and 3 (from 0), so it counts as 2.5.
    fraction: positionInCompartment(before + (places(record) - 1) / 2, total, slot.capacity),
    before: index.sorted.slice(Math.max(0, position - neighbors), position).map(toNeighbor),
    after: index.sorted.slice(position + 1, position + 1 + neighbors).map(toNeighbor),
  };
}

/** Number of records whose compartment differs between two placements (keyed by position, so it works across saves). */
export function countChanges(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): number {
  let changed = 0;
  for (const [id, pos] of after) if (before.get(id) !== pos) changed++;
  for (const id of before.keys()) if (!after.has(id)) changed++;
  return changed;
}
