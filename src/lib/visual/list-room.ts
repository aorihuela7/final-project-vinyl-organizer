/**
 * How tall a list that opens under a field may be (the collection search's
 * results): the room left between the field and the bottom of what's on
 * screen. Banners can push the search far down a phone, and the keyboard
 * takes the lower half, so a fixed height would end below the fold, with the
 * Discogs attribution out of sight. Pure TypeScript; the numbers are px.
 */

/** Shortest a list gets: below this it's of little use. */
export const MIN_LIST_PX = 160;
/** Less room than this (about three results and the attribution) and a phone brings the field up to the top of the screen. */
export const BRING_UP_BELOW_PX = 240;
/** Space kept between the list's bottom and the screen's edge. */
const EDGE_GAP_PX = 12;

/** The room under a field whose bottom is at `fieldBottom`, when what's visible ends at `visibleBottom`. */
export function roomBelow(fieldBottom: number, visibleBottom: number): number {
  return Math.floor(visibleBottom - fieldBottom - EDGE_GAP_PX);
}

/** The list's height limit: the room under the field, at least MIN_LIST_PX and at most `max` (60% of the screen). */
export function listMaxHeight(room: number, max: number): number {
  return Math.max(MIN_LIST_PX, Math.min(max, room));
}
