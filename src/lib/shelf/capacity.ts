/**
 * Live capacity for the shelf builder: how many records a shelf holds, and how
 * full each format group would be with the shelves being edited. Pure.
 */
import { SHELF_MEDIA, sectionKeyOf, type RecordMedia, type ShelfMedia } from "@/lib/layout";
import type { FurnitureConfig } from "./model";
import { rowsPerCube } from "./templates";

export type ShelfHolds = {
  /** Records the shelf holds (available compartments, honoring per-compartment capacity). */
  places: number;
  open: number;
  blocked: number;
  /** Compartments with their own capacity. */
  overrides: number;
};

export function shelfHolds(f: Pick<FurnitureConfig, "compartments" | "defaultCapacity">): ShelfHolds {
  let places = 0;
  let open = 0;
  let blocked = 0;
  let overrides = 0;
  for (const c of f.compartments) {
    if (c.status === "blocked") {
      blocked++;
      continue;
    }
    open++;
    if (c.capacity !== null && c.capacity !== undefined) overrides++;
    places += c.capacity ?? f.defaultCapacity;
  }
  return { places, open, blocked, overrides };
}

/**
 * What a shelf's card counts: its available compartments or, on CD shelves
 * built from cubes (two rows of CDs per cube, see rowsPerCube), its cubes, the
 * way the builder's "Rows of cubes" and the shelf's name count them. A cube
 * counts while at least one of its two rows is available.
 */
export function openUnits(f: Pick<FurnitureConfig, "compartments" | "template" | "media">): { count: number; unit: "compartment" | "cube" } {
  const open = f.compartments.filter((c) => c.status !== "blocked");
  if (rowsPerCube(f.template, f.media) === 1) return { count: open.length, unit: "compartment" };
  return { count: new Set(open.map((c) => `${Math.floor(c.row / 2)}:${c.col}`)).size, unit: "cube" };
}

/**
 * Whether a compartment's count badge turns mustard: once it holds more than
 * its share with the free space kept (capacity × (1 − slack), rounded up as
 * the layout rounds it), or it's full. A freshly laid-out map fills every
 * compartment it uses right up to that share, so its badges stay quiet: with
 * 10% free space, 27 of 30 is as planned and 28 of 30 is eating into it.
 */
export function eatsIntoFreeSpace(count: number, capacity: number, slackPct: number): boolean {
  if (capacity <= 0) return false;
  const slack = Math.min(Math.max(slackPct, 0), 90) / 100;
  return count >= capacity || count > Math.ceil(capacity * (1 - slack) - 1e-9);
}

export type GroupFill = {
  media: ShelfMedia;
  /** Records that have a shelf, each counted once. */
  records: number;
  /** Places those records take: as many as records, or more with thickness by format (a double album takes two). */
  taken: number;
  places: number;
  /** Places taken ÷ places, as a whole percent (0 when there are no places). */
  pct: number;
  /** Places minus the free space to leave. */
  usable: number;
  /** Places missing to keep the free space (0 when they fit), counted in each section on its own. */
  wontFit: number;
  /**
   * Records with no shelf at all: their format has no open compartment, or
   * every shelf of it has a section and they match none of them.
   */
  noShelf: number;
  /** The sections on this group's shelves ("genre:Jazz"), when records outside them have no shelf. */
  sections: string[];
};

/** What the meters need of a record: its format group, its genre (for sections), and the places it takes. */
export type FillRecord = { media: RecordMedia; genre: string | null; places: number };

/**
 * One row per format group that has records or places, laid out as the
 * initial layout does: each section on its own shelves, everything else on
 * the shelves without one. Usable places are rounded down per section
 * (capacity × (1 − slack)).
 */
export function groupFills(furniture: readonly FurnitureConfig[], records: readonly FillRecord[], slackPct: number): GroupFill[] {
  const slack = Math.min(Math.max(slackPct, 0), 90) / 100;
  return SHELF_MEDIA.map((media) => {
    // Places per part of the group: each section, and the shelves without one (null).
    const parts = new Map<string | null, { places: number; usable: number }>();
    for (const f of furniture.filter((x) => x.media === media).sort((a, b) => a.sortIndex - b.sortIndex)) {
      for (const c of f.compartments) {
        if (c.status === "blocked") continue;
        const part = parts.get(f.section ?? null) ?? { places: 0, usable: 0 };
        const cap = c.capacity ?? f.defaultCapacity;
        part.places += cap;
        part.usable += cap * (1 - slack);
        parts.set(f.section ?? null, part);
      }
    }
    const sections = [...parts.keys()].filter((k): k is string => k !== null);
    // Places needed in each part, and how many records need them.
    const needed = new Map<string | null, number>();
    let shelved = 0;
    let noShelf = 0;
    for (const r of records) {
      if (r.media !== media) continue;
      const part = sectionKeyOf(r, sections);
      if (!parts.has(part)) {
        noShelf++;
        continue;
      }
      shelved++;
      needed.set(part, (needed.get(part) ?? 0) + r.places);
    }
    let places = 0;
    let usable = 0;
    let taken = 0;
    let wontFit = 0;
    for (const [key, part] of parts) {
      const room = Math.floor(part.usable + 1e-9);
      const need = needed.get(key) ?? 0;
      places += part.places;
      usable += room;
      taken += need;
      wontFit += Math.max(0, need - room);
    }
    return {
      media,
      records: shelved,
      taken,
      places,
      pct: places > 0 ? Math.round((taken / places) * 100) : 0,
      usable,
      wontFit,
      noShelf,
      sections: noShelf > 0 ? sections : [],
    };
  }).filter((g) => g.records > 0 || g.places > 0 || g.noShelf > 0);
}
