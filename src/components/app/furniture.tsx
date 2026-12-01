"use client";

import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type { PlateLineText } from "@/lib/visual/plates";
import { DEFAULT_SLACK_PCT } from "@/lib/config";
import { eatsIntoFreeSpace } from "@/lib/shelf/capacity";

/** Widest a compartment gets on the map, so a tower doesn't fill the screen. */
export const MAX_CELL_PX = 190;

/** Frame padding (2 × 14) and the gap between compartments, in px. */
const FRAME_PX = 28;
const GAP_PX = 10;

/**
 * One compartment width for every shelf on a page (a CSS length), so a CD
 * tower is drawn at the same scale as a Kallax of LPs: the width the widest
 * shelf (most columns) gets in its container, at most MAX_CELL_PX. Needs a
 * container (`@container`) around the shelves.
 */
export function sharedCell(maxCols: number): string {
  const cols = Math.max(1, maxCols);
  return `min(${MAX_CELL_PX}px, (100cqw - ${FRAME_PX + (cols - 1) * GAP_PX}px) / ${cols})`;
}

/**
 * A piece of walnut furniture: the frame with a faint top highlight, a header
 * line in the display face (name on the left, a count on the right), the grid
 * of compartments, and two tapered legs splayed outward.
 */
export function Furniture({
  title,
  aside,
  cols,
  children,
  className = "",
  maxCell = MAX_CELL_PX,
  minCell,
  label,
}: {
  title: ReactNode;
  aside?: ReactNode;
  cols: number;
  children: ReactNode;
  className?: string;
  /** Widest a compartment gets: px, or a CSS length shared by every shelf on the page (sharedCell). */
  maxCell?: number | string;
  /** Narrowest a compartment gets, in px: past that the furniture is wider than its container, which then scrolls sideways (the builder's preview). */
  minCell?: number;
  label?: string;
}) {
  // Frame padding plus the gaps between compartments.
  const extra = (cols - 1) * GAP_PX + FRAME_PX;
  const maxWidth = typeof maxCell === "number" ? cols * maxCell + extra : `calc(${cols} * ${maxCell} + ${extra}px)`;
  const minWidth = minCell ? cols * minCell + extra : undefined;
  return (
    <section aria-label={label} className={`relative mb-[34px] w-full ${className}`} style={{ maxWidth, minWidth }}>
      <div className="surface-walnut relative rounded-[4px] px-[14px] pt-[14px] pb-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.15)]">
        {/* On a narrow shelf (a one-column tower, a single cube) the name wraps and the count goes under it, instead of cutting them. */}
        <div className="-mt-1 mb-2.5 flex flex-wrap justify-between gap-x-2.5 px-0.5 font-display text-sm text-on-walnut">
          <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
          {aside !== undefined && <span className="shrink-0 tabular-nums">{aside}</span>}
        </div>
        <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(${minCell ? `${minCell}px` : 0}, 1fr))` }}>
          {children}
        </div>
      </div>
      <Leg side="left" />
      <Leg side="right" />
    </section>
  );
}

function Leg({ side }: { side: "left" | "right" }) {
  const style: CSSProperties = {
    background: "var(--gradient-leg)",
    transform: `skewX(${side === "left" ? 8 : -8}deg)`,
    [side]: 26,
  };
  return <span aria-hidden className="absolute -bottom-[32px] h-[34px] w-3 rounded-b-[6px]" style={style} />;
}

export type CompartmentProps = {
  children?: ReactNode;
  plate?: ReactNode;
  blocked?: ReactNode;
  found?: boolean;
  aspect?: number;
  interactive?: boolean;
  ariaLabel?: string;
  ariaPressed?: boolean;
  onActivate?: () => void;
  dataSlot?: string;
};

/**
 * One compartment: the interior (walnut, with inset shadows from the top and
 * the left) and its brass plate centered below. A container, so the plate and
 * the count shrink in narrow compartments.
 */
export function Compartment(props: CompartmentProps) {
  return (
    <div className="@container grid min-w-0 content-start" data-slot={props.dataSlot}>
      <Cell of={props} className="gap-1.5">
        <Interior {...props} />
        <PlateSpot plate={props.plate} />
      </Cell>
    </div>
  );
}

/**
 * A cube with a CD insert: two rows of CDs, each its own compartment, in one
 * opening with the insert's board across the middle, so the map and the
 * builder show cubes the way they're counted at the shelf. The top row's plate
 * is fixed to the board; the bottom row's sits under the cube, like any other.
 * Without plates (the builder) the board is a thin line. Each row's button
 * takes its own plate: the top row the board under it, the bottom row the
 * plate under the cube.
 */
export function CdCube({ top, bottom }: { top: CompartmentProps; bottom: CompartmentProps }) {
  return (
    <div className="@container grid min-w-0 content-start" data-cube>
      <div className="grid" data-slot={top.dataSlot}>
        <Cell of={top}>
          <Interior {...top} />
          <div className={`grid bg-walnut shadow-[inset_0_1px_0_rgb(255_255_255/0.14),inset_0_-1px_0_rgb(0_0_0/0.3)] ${top.plate === null ? "h-[3px]" : "py-[3px]"}`}>
            {top.plate !== null && <PlateSpot plate={top.plate} />}
          </div>
        </Cell>
      </div>
      <div className="grid" data-slot={bottom.dataSlot}>
        <Cell of={bottom} className="gap-1.5">
          <Interior {...bottom} />
          <PlateSpot plate={bottom.plate} />
        </Cell>
      </div>
    </div>
  );
}

/**
 * The cells of a shelf's grid, row by row: one per compartment, or one per
 * cube on CD shelves built from cubes (`perCube` 2), with a lone row of CDs
 * left at the bottom when the shelf has an odd number of them.
 */
export function shelfCells(rows: number, cols: number, perCube: 1 | 2, compartment: (row: number, col: number) => CompartmentProps): ReactNode[] {
  const cells: ReactNode[] = [];
  for (let row = 0; row < rows; row += perCube) {
    for (let col = 0; col < cols; col++) {
      const key = `${row}:${col}`;
      cells.push(
        perCube === 2 && row + 1 < rows ? (
          <CdCube key={key} top={compartment(row, col)} bottom={compartment(row + 1, col)} />
        ) : (
          <Compartment key={key} {...compartment(row, col)} />
        ),
      );
    }
  }
  return cells;
}

/** Blocked compartments have no plate; an invisible one keeps the rows aligned. `null` means no plate at all (the builder). */
function PlateSpot({ plate }: { plate: ReactNode }) {
  return plate !== undefined ? plate : <span aria-hidden className="invisible block h-[23px]" />;
}

/**
 * The part of a compartment you tap: all of it, its plate included, so a
 * finger has more than the interior to aim at (a row of CDs on a phone is
 * about 38 px tall; with its plate, over 60). The plate keeps its look of
 * engraved brass: no hover, the default cursor (surface-plate). Its text is
 * part of the button's name (compartmentLabel). Not interactive: just a box.
 */
function Cell({ of: c, className = "", children }: { of: CompartmentProps; className?: string; children: ReactNode }) {
  if (!c.interactive) return <div className={`grid ${className}`}>{children}</div>;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      c.onActivate?.();
    }
  };
  return (
    // From 900 px up the brass rail stays at the top of the screen: a compartment that gets focus scrolls in below it, not under it.
    <div
      role="button"
      tabIndex={0}
      aria-label={c.ariaLabel}
      aria-pressed={c.ariaPressed}
      onClick={c.onActivate}
      onKeyDown={onKeyDown}
      // Focused, it's drawn over its neighbors, so its ring isn't hidden under the row below (a CD cube's two rows touch).
      className={`relative grid focus-visible:z-[1] min-[900px]:scroll-mt-[72px] ${className}`}
    >
      {children}
    </div>
  );
}

/** A compartment's interior (with the found record's outline), or the dark panel of a blocked one. */
function Interior({ children, blocked, found, aspect = 1, interactive }: CompartmentProps) {
  if (blocked !== undefined) {
    return (
      <div
        className={`grid place-items-center bg-walnut-blocked px-1 text-center text-[13px] text-on-walnut @max-[80px]:text-2xs ${interactive ? "cursor-pointer" : ""}`}
        style={{ aspectRatio: aspect }}
      >
        {/* Too narrow for the word (a wide shelf on a phone): the dark panel says it, and screen readers still get it. */}
        <span className="@max-[40px]:sr-only">{blocked}</span>
      </div>
    );
  }
  return (
    <div
      className={`surface-interior relative overflow-hidden ${interactive ? "cursor-pointer" : ""} ${found ? "outline-3 -outline-offset-1 outline-mustard" : ""}`}
      style={{ aspectRatio: aspect }}
      data-found={found ? "true" : undefined}
    >
      {children}
    </div>
  );
}

export type { PlateLineText };

/**
 * A brass nameplate, engraved and screwed to the wood (not a button): one
 * line for letter ranges, two only in the genre case. Narrow compartments
 * (phones) get a compact plate: no screws and less padding under 100 px, a
 * smaller face under 80 px, and the range written tight ("Ma–Mo") when even
 * that doesn't fit, so a two-letter range is never cut. In a narrow
 * compartment a single genre line breaks into the genre over its range.
 */
export function Plate({ lines, title }: { lines: Array<string | PlateLineText>; title?: string }) {
  const single = lines.length === 1;
  return (
    <span
      title={title}
      className="surface-plate mx-auto block max-w-[92%] truncate px-3.5 py-[3px] text-center font-display text-sm leading-[1.2] @max-[100px]:px-1.5 @max-[100px]:before:hidden @max-[100px]:after:hidden @max-[80px]:text-xs @max-[64px]:max-w-full"
    >
      {lines.map((line, i) => {
        const { lead, text, tight } = typeof line === "string" ? { lead: undefined, text: line, tight: undefined } : line;
        // Year ranges ("1972 – 1979") need the tight form sooner than letter ranges ("Ma – Mo").
        const long = text.length > 7;
        return (
          <span key={i} className="block truncate">
            {lead && (
              <>
                <span className={single ? "@max-[80px]:block @max-[80px]:truncate" : ""}>{lead}</span>{" "}
              </>
            )}
            <span className={lead && single ? "@max-[80px]:block @max-[80px]:truncate" : ""}>
              {tight ? (
                <>
                  <span className={long ? "@max-[80px]:hidden" : "@max-[64px]:hidden"}>{text}</span>
                  <span className={long ? "hidden @max-[80px]:inline" : "hidden @max-[64px]:inline"}>{tight}</span>
                </>
              ) : (
                text
              )}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * The count in a compartment's top-right corner: mustard once the compartment
 * has eaten into its free space, or is full (eatsIntoFreeSpace), so a freshly
 * generated map doesn't light up every other compartment.
 */
export function CountBadge({
  count,
  capacity,
  long,
  short,
  slackPct = DEFAULT_SLACK_PCT,
}: {
  count: number;
  capacity: number;
  long: string;
  short: string;
  slackPct?: number;
}) {
  const tight = eatsIntoFreeSpace(count, capacity, slackPct);
  return (
    <span
      aria-hidden
      className={`absolute top-[5px] right-1.5 rounded-[3px] px-[5px] text-2xs leading-[1.3] tabular-nums ${
        tight ? "bg-mustard font-semibold text-ink" : "bg-(--color-badge) text-on-walnut"
      }`}
    >
      <span className="@max-[80px]:hidden">{long}</span>
      <span className="hidden @max-[80px]:inline">{short}</span>
    </span>
  );
}
