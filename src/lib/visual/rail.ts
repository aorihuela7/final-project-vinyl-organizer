/**
 * The brass rail (the collection bar): one segment per value of the first sort
 * level, as wide as its share of the group's records. Letters for artist,
 * title, or label ("#" for digits), genre names for genre, decades for year.
 * Pure: the UI translates genre names and positions the marker.
 */
import type { ShelfIndex, SortLevel, SortSettings } from "@/lib/layout";
import { firstLetter } from "./plates";

export type RailSegment = {
  /** Canonical value: a letter, "#", a genre, a decade like "1970", or "" for no year. */
  key: string;
  kind: "letter" | "genre" | "decade";
  count: number;
  /** Index of the segment's first record in the group's order. */
  start: number;
  firstRecordId: string;
  firstSlotId: string;
};

/** What the rail's segments are for a first sort level (the tour names them too). */
export function railKind(level: SortLevel): RailSegment["kind"] {
  return level === "genre" ? "genre" : level === "year" ? "decade" : "letter";
}

const segmentsCache = new WeakMap<ShelfIndex, Map<SortLevel, RailSegment[]>>();

/**
 * The rail's segments, worked out once per index and first sort level (an
 * index is never changed, only replaced), so a tap that renders the map again
 * doesn't read every record's first letter again. Don't change what it returns.
 */
export function railSegments(index: ShelfIndex, settings: SortSettings): RailSegment[] {
  const top = settings.levels[0]!;
  let byLevel = segmentsCache.get(index);
  const cached = byLevel?.get(top);
  if (cached) return cached;
  const segments = segmentsOf(index, top);
  if (!byLevel) segmentsCache.set(index, (byLevel = new Map()));
  byLevel.set(top, segments);
  return segments;
}

function segmentsOf(index: ShelfIndex, top: SortLevel): RailSegment[] {
  const kind = railKind(top);
  const segments: RailSegment[] = [];
  index.sorted.forEach((r, i) => {
    const k = index.keys.get(r.id)!;
    const key = top === "genre" ? k.genre : top === "year" ? (k.year === null ? "" : String(Math.floor(k.year / 10) * 10)) : firstLetter(k[top]);
    const last = segments[segments.length - 1];
    if (last && last.key === key) last.count++;
    else segments.push({ key, kind, count: 1, start: i, firstRecordId: r.id, firstSlotId: index.slotOf.get(r.id)!.id });
  });
  return segments;
}

/** Where a record falls on its group's rail, from 0 to 1 (the middle of its place). */
export function railPosition(index: ShelfIndex, recordId: string): number | null {
  const i = index.positionOf.get(recordId);
  if (i === undefined || index.sorted.length === 0) return null;
  return (i + 0.5) / index.sorted.length;
}

/** One button on the rail: segments `first` to `last` (indexes), with their records and what it says. */
export type RailButton = {
  first: number;
  last: number;
  count: number;
  /** The text on the button: the segment's own label, a range ("N–Q"), or one of its labels. */
  label: string;
};

/** Smallest a rail button gets, in px: about a fingertip (WCAG's 24 px target size). */
export const RAIL_MIN_BUTTON = 24;

/** About how wide a label is in the rail's face (Belleza, 14 px), padding included. */
export const railTextWidth = (text: string) => Array.from(text).length * 7.4 + 8;

/**
 * The rail's buttons at a given width. A segment whose label fits (and that
 * is at least a fingertip wide) is a button of its own. Consecutive segments
 * that don't fit are merged into buttons that say their range ("N–Q"; with
 * `ranges` off, as for genres, the first name): a long run is split into
 * several, each wide enough for its range. What's left of a run that can't
 * say its range, or is narrower than a fingertip, joins the button before it
 * (the one after, at the start of the rail), which then says the range, or
 * keeps its own label when the range doesn't fit. So every button is at least
 * `minWidth` wide and says what it holds: no blank segments. Width 0 (not
 * measured yet) keeps one button per segment.
 */
export function railButtons(
  segments: ReadonlyArray<{ count: number; label: string }>,
  width: number,
  { minWidth = RAIL_MIN_BUTTON, textWidth = railTextWidth, ranges = true }: { minWidth?: number; textWidth?: (text: string) => number; ranges?: boolean } = {},
): RailButton[] {
  if (width <= 0) return segments.map((s, i) => ({ first: i, last: i, count: s.count, label: s.label }));
  const total = segments.reduce((n, s) => n + s.count, 0) || 1;
  const px = (count: number) => (count / total) * width;
  const rangeOf = (first: number, last: number) => `${segments[first]!.label}–${segments[last]!.label}`;
  /** What a group of segments says when none of them fits alone: its range, or its first label. */
  const runLabel = (first: number, last: number) => (ranges && last > first ? rangeOf(first, last) : segments[first]!.label);
  const fits = (i: number) => px(segments[i]!.count) >= Math.max(minWidth, textWidth(segments[i]!.label));

  // `own`: the segment whose label fits alone, if the button has one.
  type Button = { first: number; last: number; count: number; own: number | null };
  const buttons: Button[] = [];
  /** The run's segments not in a button yet, waiting at the start of the rail for the next button. */
  let waiting: Button | null = null;

  let i = 0;
  while (i < segments.length) {
    if (fits(i)) {
      const b: Button = { first: i, last: i, count: segments[i]!.count, own: i };
      if (waiting) {
        b.first = waiting.first;
        b.count += waiting.count;
        waiting = null;
      }
      buttons.push(b);
      i++;
      continue;
    }
    // A run of segments that don't fit alone: cut it into groups wide enough to say their range.
    const chunks: Button[] = [];
    let open: Button | null = null;
    while (i < segments.length && !fits(i)) {
      if (open === null) open = { first: i, last: i, count: segments[i]!.count, own: null };
      else {
        open.last = i;
        open.count += segments[i]!.count;
      }
      if (px(open.count) >= Math.max(minWidth, textWidth(runLabel(open.first, open.last)))) {
        chunks.push(open);
        open = null;
      }
      i++;
    }
    // What's left joins the last group of the run…
    const lastChunk = chunks[chunks.length - 1];
    if (open && lastChunk) {
      lastChunk.last = open.last;
      lastChunk.count += open.count;
      open = null;
    }
    buttons.push(...chunks);
    if (!open) continue;
    // …or, when the whole run can't say its range, the button before it (the one after, at the start).
    const before = buttons[buttons.length - 1];
    if (before) {
      before.last = open.last;
      before.count += open.count;
    } else waiting = open;
  }
  // A rail that's all one narrow run.
  if (waiting) buttons.push(waiting);

  return buttons.map((b) => {
    let label: string;
    if (b.first === b.last) label = segments[b.first]!.label;
    else if (b.own === null) label = runLabel(b.first, b.last);
    else label = ranges && textWidth(rangeOf(b.first, b.last)) <= px(b.count) ? rangeOf(b.first, b.last) : segments[b.own]!.label;
    return { first: b.first, last: b.last, count: b.count, label };
  });
}
