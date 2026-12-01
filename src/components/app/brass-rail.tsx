"use client";

import { memo, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { displayArtist, type SortSettings } from "@/lib/layout";
import type { MediaView } from "@/lib/shelf/model";
import { railButtons, railKind, railSegments, railTextWidth, type RailSegment } from "@/lib/visual/rail";
import { genreName } from "@/i18n/core";
import { useI18n } from "@/i18n/client";

type Props = {
  view: MediaView;
  settings: SortSettings;
  /** The found record: the mustard marker slides to where it falls. */
  foundId: string | null;
  /** Scroll to the compartment where a segment starts. */
  onJump: (slotId: string) => void;
  /** Dragging the marker and letting go there (or Enter after the arrow keys) picks the record at that spot, like a search. */
  onPick?: (recordId: string) => void;
};

/**
 * The brass rail: the whole format group from start to end, one engraved
 * segment per letter, genre, or decade, each as wide as its share of records.
 * Segments too narrow to name are merged into a range ("N–Q"), so no button
 * is blank or thinner than a fingertip. The rail is one tab stop: the arrow
 * keys move along it and Enter jumps. The marker hangs below the rail, so it
 * never hides a letter: mustard on the found record, or parked in brass at
 * the start when this group has none, ready to be dragged.
 */
export const BrassRail = memo(function BrassRail({ view, settings, foundId, onJump, onPick }: Props) {
  const { t, locale } = useI18n();
  const segments = useMemo(() => railSegments(view.index, settings), [view.index, settings]);
  const items = useMemo<RailItem[]>(() => {
    const label = (s: RailSegment) => {
      if (s.kind === "genre") return genreName(locale, s.key);
      if (s.kind === "decade") return s.key ? t("rail.decade", { decade: s.key }) : t("map.noYear");
      return s.key;
    };
    return segments.map((s) => ({ key: `${s.key}-${s.start}`, label: label(s), count: s.count, slotId: s.firstSlotId }));
  }, [segments, locale, t]);
  if (segments.length === 0) return null;

  const sorted = view.index.sorted;
  const found = foundId ? view.index.positionOf.get(foundId) : undefined;
  const drag: RailDrag | undefined = onPick
    ? {
        count: sorted.length,
        index: found ?? 0,
        parked: found === undefined,
        describe: (i) => `${displayArtist(sorted[i]!.artist)}, ${sorted[i]!.title}`,
        label: t("rail.marker"),
        onPick: (i) => onPick(sorted[i]!.id),
      }
    : undefined;

  return (
    <RailBar
      items={items}
      // Ranges read well for letters ("N–Q"), not for genres or decades.
      ranges={railKind(settings.levels[0]!) === "letter"}
      marker={found === undefined ? null : (found + 0.5) / sorted.length}
      drag={drag}
      onJump={onJump}
      ariaLabel={t("rail.label", { media: t(`mediaShort.${view.media}`), first: items[0]!.label, last: items[items.length - 1]!.label })}
    />
  );
});

/** One segment of the rail: what it says, how many records, and the compartment where it starts. */
export type RailItem = { key: string; label: string; count: number; slotId: string };

/** What a draggable marker needs: how many records, which one it's on, and what to do when one is picked. */
export type RailDrag = {
  count: number;
  /** The found record's place in the group, or 0 when the marker is parked. */
  index: number;
  /** No record of this group is found: the marker waits at the start, in brass. */
  parked: boolean;
  /** The record at a place, for the bubble and screen readers. */
  describe: (index: number) => string;
  label: string;
  onPick: (index: number) => void;
};

/**
 * The rail itself: buttons sized by count, engraved separators between them,
 * and the marker. From 900 px up it stays at the top of the screen while its
 * format group's shelves scroll under it, so the marker's slide is seen.
 */
export function RailBar({
  items,
  ranges,
  marker,
  drag,
  onJump,
  ariaLabel,
}: {
  items: RailItem[];
  ranges: boolean;
  /** Where the found record falls, from 0 to 1 (a rail without a draggable marker). */
  marker: number | null;
  drag?: RailDrag;
  onJump: (slotId: string) => void;
  ariaLabel: string;
}) {
  const { t } = useI18n();
  const rail = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // How wide a label really is in the rail's face, padding included (an estimate until it's measured).
  const [textWidth, setTextWidth] = useState<(text: string) => number>(() => railTextWidth);
  // Measured before the first paint (no flash of unmerged segments), and again whenever the rail changes size or its face loads.
  useLayoutEffect(() => {
    const el = rail.current;
    if (!el) return;
    let alive = true;
    const measureText = () => {
      const context = document.createElement("canvas").getContext("2d");
      if (!context) return;
      context.font = getComputedStyle(el).font;
      const cache = new Map<string, number>();
      setTextWidth(() => (text: string) => {
        let width = cache.get(text);
        // The text, the button's padding (px-1 on each side), and a pixel to spare.
        if (width === undefined) cache.set(text, (width = context.measureText(text).width + 9));
        return width;
      });
    };
    setWidth(el.clientWidth);
    measureText();
    void document.fonts?.ready.then(() => alive && measureText());
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, []);
  const buttons = useMemo(() => railButtons(items, width, { ranges, textWidth }), [items, width, ranges, textWidth]);
  // One tab stop for the whole rail: the button last moved to (roving tabindex).
  const [current, setCurrent] = useState(0);
  const stop = Math.min(current, buttons.length - 1);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = Math.min(buttons.length - 1, Math.max(0, to));
    setCurrent(next);
    refs.current[next]?.focus();
  };

  return (
    <div className="min-[900px]:sticky min-[900px]:top-0 min-[900px]:z-10 min-[900px]:-mx-2 min-[900px]:bg-wall/90 min-[900px]:px-2 min-[900px]:pt-2 min-[900px]:pb-0.5 min-[900px]:backdrop-blur-sm">
      {/* Named once, on the landmark: the toolbar inside it (one tab stop, arrow keys) would only say the same again.
          Its bottom padding is the room the marker hangs into, so the tour's spotlight, which frames it, holds the marker too. */}
      <nav aria-label={ariaLabel} className="relative pb-3.5" data-tour="rail">
        <div ref={rail} role="toolbar" className="surface-rail relative flex h-[34px] overflow-hidden rounded-[17px] font-display text-sm">
          {buttons.map((b, i) => {
            const first = items[b.first]!;
            const last = items[b.last]!;
            const vars = { first: first.label, last: last.label, label: first.label, count: b.count };
            // The tooltip says the same as the name, so screen readers don't hear the count twice (once more as a description).
            const name = b.first === b.last ? t("rail.segmentGo", vars) : t("rail.rangeGo", vars);
            return (
              <button
                key={first.key}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                tabIndex={i === stop ? 0 : -1}
                onClick={() => {
                  setCurrent(i);
                  onJump(first.slotId);
                }}
                onKeyDown={(e) => onKeyDown(e, i)}
                onFocus={() => setCurrent(i)}
                title={name}
                aria-label={name}
                // The focus ring is drawn inside the button: the rail's rounded, clipped edge would hide one outside.
                className={`relative flex h-full min-w-0 basis-0 items-center justify-center first:rounded-l-[17px] last:rounded-r-[17px] hover:bg-white/15 focus-visible:z-10 focus-visible:bg-white/30 focus-visible:-outline-offset-3 focus-visible:shadow-none ${
                  i > 0 ? "before:absolute before:top-2 before:bottom-2 before:left-0 before:w-px before:bg-(--color-rail-line)" : ""
                }`}
                style={{ flexGrow: b.count }}
              >
                <span aria-hidden className="block min-w-0 truncate px-1 text-center [text-shadow:0_1px_0_rgb(255_255_255/0.45)]">
                  {b.label}
                </span>
              </button>
            );
          })}
        </div>
        {drag ? (
          <DraggableMarker rail={rail} drag={drag} />
        ) : (
          marker !== null && (
            <span aria-hidden className={`pointer-events-none absolute top-[25px] -translate-x-1/2 bg-mustard ${MARKER_PILL} ${MARKER_SLIDE}`} style={{ left: markerLeft(marker) }} />
          )
        )}
      </nav>
    </div>
  );
}

/** The marker's pill: 14 px wide with a 2 px ink ring, hanging from 25 px down to 12 px under the rail. */
const MARKER_PILL = "h-[21px] w-3.5 rounded-[7px] shadow-[0_0_0_2px_var(--color-ink)]";
/** The found moment: the marker slides to the record (1 s), or jumps there when the user asked for less motion. */
const MARKER_SLIDE = "transition-[left] duration-1000 ease-[cubic-bezier(.3,.9,.25,1)] motion-reduce:transition-none";
/** Where the marker hangs, kept inside the rail's ends so it never sticks out past the rounded brass. */
const markerLeft = (fraction: number) => `clamp(7px, ${fraction * 100}%, calc(100% - 7px))`;

/**
 * The marker as a slider. Drag it along the rail (a bubble names the record
 * under it) and let go to pick that record. With the keyboard, the arrow keys
 * only preview (the bubble names the record; Page Up/Down jump ten, Home and
 * End go to the ends) and Enter picks; Escape or leaving puts it back.
 */
function DraggableMarker({ rail, drag }: { rail: RefObject<HTMLDivElement | null>; drag: RailDrag }) {
  const { count, index, parked } = drag;
  // While dragging: where the pointer is, from 0 to 1.
  const [dragging, setDragging] = useState<number | null>(null);
  // While previewing with the keyboard: the record the marker is on.
  const [preview, setPreview] = useState<number | null>(null);
  const press = useRef<{ x: number; moved: boolean } | null>(null);
  const placeAt = (fraction: number) => Math.min(count - 1, Math.max(0, Math.floor(fraction * count)));
  const middleOf = (i: number) => (i + 0.5) / count;
  const fractionAt = (clientX: number) => {
    const box = rail.current?.getBoundingClientRect();
    if (!box || box.width === 0) return middleOf(index);
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  };

  const onPointerDown = (e: PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    press.current = { x: e.clientX, moved: false };
    setPreview(null);
    // The bubble names the record under the marker while it's held.
    setDragging(middleOf(index));
  };
  const onPointerMove = (e: PointerEvent<HTMLSpanElement>) => {
    const p = press.current;
    if (!p) return;
    // A few pixels of wobble is still a tap, not a drag.
    if (!p.moved && Math.abs(e.clientX - p.x) < 4) return;
    p.moved = true;
    setDragging(fractionAt(e.clientX));
  };
  const onPointerUp = (e: PointerEvent<HTMLSpanElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    setDragging(null);
    // Let go after a drag: that record. A tap: the found record again (its card comes back); nothing when parked.
    if (p.moved) drag.onPick(placeAt(fractionAt(e.clientX)));
    else if (!parked) drag.onPick(index);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    const from = preview ?? index;
    let to: number | null = step !== undefined ? from + step : null;
    if (e.key === "Home") to = 0;
    if (e.key === "End") to = count - 1;
    if (to !== null) {
      e.preventDefault();
      setPreview(Math.min(count - 1, Math.max(0, to)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      setPreview(null);
      drag.onPick(from);
    } else if (e.key === "Escape" && preview !== null) {
      e.preventDefault();
      setPreview(null);
    }
  };

  // Kept inside the group, also if it shrinks while the marker is being moved.
  const shown = Math.min(count - 1, dragging !== null ? placeAt(dragging) : (preview ?? index));
  const moving = dragging !== null || preview !== null;
  const at = dragging ?? middleOf(preview ?? index);
  return (
    <>
      <span
        role="slider"
        tabIndex={0}
        aria-label={drag.label}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={shown + 1}
        aria-valuetext={drag.describe(shown)}
        data-rail-marker={parked ? "parked" : "found"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          press.current = null;
          setDragging(null);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setPreview(null)}
        // A 44 × 44 px hit area around the pill, for fingers; it reaches only the rail's bottom edge, so the letters stay tappable.
        // Its focus ring is drawn around the pill itself, not around the whole area.
        className={`group absolute top-6 z-10 flex h-11 w-11 -translate-x-1/2 touch-none justify-center select-none focus-visible:shadow-none focus-visible:outline-none ${
          dragging === null ? "cursor-grab" : "cursor-grabbing"
        } ${moving ? "" : MARKER_SLIDE}`}
        style={{ left: markerLeft(at) }}
      >
        {/* Mustard only on the found record: a parked marker stays brass, also while it's moved, until a record is picked. */}
        <span
          aria-hidden
          className={`mt-px ${MARKER_PILL} group-focus-visible:shadow-[0_0_0_2px_var(--color-ink),0_0_0_4px_var(--color-paper),0_0_0_6px_var(--color-ink)] ${parked ? "bg-brass" : "bg-mustard"}`}
        />
      </span>
      {moving && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-[52px] z-20 w-max max-w-64 truncate rounded-card bg-ink px-3 py-1.5 text-sm text-paper shadow-tooltip"
          // Anchored at the same share of its own width as the marker's share of the rail: always over the marker, never past the rail's ends.
          style={{ left: `${middleOf(shown) * 100}%`, transform: `translateX(-${middleOf(shown) * 100}%)` }}
        >
          {drag.describe(shown)}
        </span>
      )}
    </>
  );
}
