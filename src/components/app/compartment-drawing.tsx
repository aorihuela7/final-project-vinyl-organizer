"use client";

import { memo, useMemo } from "react";
import { leanLayout, locatorOf, type LeanRecord, type RecordSize } from "@/lib/visual/lean";
import { recordColor } from "@/lib/design";

/** out: taken to a temporary location; drawn hollow, so its spot shows. */
export type DrawingRecord = { id: string; size: RecordSize; out?: boolean; places?: number };

type Props = {
  records: readonly DrawingRecord[];
  capacity: number;
  /** viewBox size: 100 × 100 for a square cube, 160 × 100 for the record detail. */
  width?: number;
  height?: number;
  /**
   * The record that was found: mustard with an ink outline, never thinner than
   * about 3 px on screen, and a locator (a mustard marker above it and a tick
   * on the floor under it), so it can be spotted without telling colors apart.
   * It stays where it is, on the floor like the rest.
   */
  foundId?: string | null;
  /** Called with the record under the pointer (compartment view only). */
  onHover?: (id: string | null) => void;
  onPick?: (id: string) => void;
  className?: string;
};

/** A stable seed per compartment content, so the same compartment looks the same everywhere. */
function seedOf(records: readonly DrawingRecord[]): number {
  let h = records.length;
  for (const r of records.slice(0, 3)) for (let i = 0; i < r.id.length; i++) h = (Math.imul(h, 31) + r.id.charCodeAt(i)) | 0;
  return h >>> 0;
}

const pct = (share: number) => `${(share * 100).toFixed(2)}%`;

/**
 * One compartment seen from the front, as an SVG: one thin shape per record in
 * shelf order, each one record's share of the capacity wide, colored by a hash
 * of its ID, with heights by size, leaning into the free space. One component
 * in three sizes (map, compartment view, record detail), so a compartment
 * looks identical everywhere. Memoized: typing in the search doesn't redraw it.
 * Its parent is the positioned interior: the locator is laid over the drawing
 * in pixels, so it's the same size in every one of them. That box must have
 * the viewBox's shape (width × height), or the drawing is letterboxed in it
 * and the locator misses the record: a bordered interior is box-content, so
 * its aspect ratio is its inside's, not its border's.
 */
export const CompartmentDrawing = memo(function CompartmentDrawing({
  records,
  capacity,
  width = 100,
  height = 100,
  foundId = null,
  onHover,
  onPick,
  className = "",
}: Props) {
  const layout = useMemo(() => leanLayout(records, { capacity, width, height, seed: seedOf(records) }), [records, capacity, width, height]);
  const scale = width / 100;
  const interactive = !!(onHover || onPick);
  const found = foundId ? layout.records.find((r) => r.id === foundId) : undefined;
  const at = found ? locatorOf(found, layout, width, height) : null;

  return (
    <>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`absolute inset-0 block h-full w-full ${className}`}
        aria-hidden="true"
        onMouseLeave={onHover ? () => onHover(null) : undefined}
      >
        {layout.records.map((r, i) => (
          <RecordShape
            key={r.id}
            record={r}
            out={!!records[i]?.out}
            floor={layout.floor}
            found={r.id === foundId}
            scale={scale}
            interactive={interactive}
            onHover={onHover}
            onPick={onPick}
          />
        ))}
      </svg>
      {at && (
        <>
          {/* A marker pointing down at the record's top; kept inside the compartment when the record nearly touches its ceiling. */}
          <svg
            aria-hidden="true"
            data-locator
            viewBox="0 0 12 10"
            className="pointer-events-none absolute z-[1] h-[10px] w-[12px] -translate-x-1/2 -translate-y-full overflow-visible"
            style={{ left: pct(at.topX), top: `max(10px, ${pct(at.topY)})` }}
          >
            <path d="M1 1 H11 L6 9 Z" fill="var(--color-mustard)" stroke="var(--color-ink)" strokeWidth="1" strokeLinejoin="round" />
          </svg>
          {/* A tick on the floor under its base. */}
          <span
            aria-hidden="true"
            data-locator-tick
            className="pointer-events-none absolute bottom-0 z-[1] h-[3px] -translate-x-1/2 rounded-t-[1px] bg-mustard shadow-[0_0_0_1px_var(--color-ink)]"
            style={{ left: pct(at.baseX), width: `max(10px, ${pct(at.baseWidth)})` }}
          />
        </>
      )}
    </>
  );
});

function RecordShape({
  record: r,
  out,
  floor,
  found,
  scale,
  interactive,
  onHover,
  onPick,
}: {
  record: LeanRecord;
  out: boolean;
  floor: number;
  found: boolean;
  scale: number;
  interactive: boolean;
  onHover?: (id: string | null) => void;
  onPick?: (id: string) => void;
}) {
  const box = { x: r.x.toFixed(2), y: (floor - r.height).toFixed(2), width: r.width.toFixed(2), height: r.height.toFixed(2) };
  return (
    <g transform={`rotate(${(-r.angle).toFixed(2)} ${r.x.toFixed(2)} ${floor.toFixed(2)})`}>
      {/* The found record: an ink outline 3 px wide on screen at any size, under a mustard body that adds 1.5 px. */}
      {found && <rect {...box} fill="var(--color-ink)" stroke="var(--color-ink)" strokeWidth={3} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      <rect
        {...box}
        data-found-record={found ? "" : undefined}
        vectorEffect={found ? "non-scaling-stroke" : undefined}
        style={{
          fill: found ? "var(--color-mustard)" : out ? "none" : recordColor(r.id),
          stroke: found ? "var(--color-mustard)" : out ? "var(--color-on-walnut)" : "var(--color-record-stroke)",
          strokeWidth: found ? 1.5 : (out ? 0.3 : 0.2) * scale,
          strokeDasharray: out && !found ? `${1.2 * scale} ${0.8 * scale}` : undefined,
          cursor: interactive ? "pointer" : undefined,
        }}
        onMouseEnter={onHover ? () => onHover(r.id) : undefined}
        onClick={onPick ? () => onPick(r.id) : undefined}
      />
    </g>
  );
}
