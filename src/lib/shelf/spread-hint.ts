/**
 * Records added one by one go where the sort order puts them, and a
 * compartment fills to its capacity before the next one gets any: the free
 * space is only spread by Generate map. Someone entering the records they
 * already have, in a collection started from scratch, gets a map that doesn't
 * match their shelf until they generate it again, so the map says so once a
 * compartment is full or after about 20 records.
 */
import { placesOf, type SortSettings } from "@/lib/layout";
import type { MediaView } from "./model";

/** About this many records added by hand before the hint shows, even with no compartment full. */
export const SPREAD_HINT_AFTER = 20;

export function suggestSpreading(recordCount: number, views: readonly MediaView[], settings: SortSettings): boolean {
  if (recordCount === 0) return false;
  if (recordCount >= SPREAD_HINT_AFTER) return true;
  return views.some(({ index }) =>
    index.slots.some((slot) => (index.bySlot.get(slot.id) ?? []).reduce((load, r) => load + placesOf(r, settings), 0) >= slot.capacity),
  );
}
