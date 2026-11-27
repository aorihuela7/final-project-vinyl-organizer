import { displayArtist, parseSection, type Location, type Move, type Slot } from "@/lib/layout";
import { genreName, type Locale, type Translator } from "@/i18n/core";
import type { FurnitureConfig, OffMapReason } from "./model";
import { rowsPerCube } from "./templates";

type T = Translator["t"];

/**
 * "row 2, column 3" (1-based), dropping the part that doesn't apply to towers,
 * single rows, crates, and boxes. On CD shelves built from cubes, where each
 * cube holds two rows of CDs and each row is its own compartment, the place is
 * the cube's, counted the way someone standing at the shelf counts cubes, plus
 * which of its two rows: "row 2, column 1, bottom row of CDs" (the fourth row
 * of CDs is in the second row of cubes).
 */
export function slotPlace(
  slot: Pick<Slot, "row" | "col">,
  furniture: Pick<FurnitureConfig, "rows" | "cols" | "template" | "media"> | undefined,
  t: T,
): string {
  const rows = furniture?.rows ?? 2;
  const cols = furniture?.cols ?? 2;
  if (furniture && rowsPerCube(furniture.template, furniture.media) === 2) {
    const which = t(slot.row % 2 === 0 ? "place.topRow" : "place.bottomRow");
    const cubeRows = Math.ceil(rows / 2);
    // A single cube: which row is all there is to say.
    if (cubeRows === 1 && cols === 1) return which;
    return t("place.inCube", { place: gridPlace(Math.floor(slot.row / 2), slot.col, cubeRows, cols, t), which });
  }
  if (furniture?.template === "crates" && rows === 1) return t("place.crate", { n: slot.col + 1 });
  if (furniture?.template === "record_box" && rows === 1) return t("place.box", { n: slot.col + 1 });
  return gridPlace(slot.row, slot.col, rows, cols, t);
}

/** A place in a grid of compartments (or of cubes): "row 2, column 3", "column 3" in a single row, "shelf 2 from the top" in a tower. */
function gridPlace(row: number, col: number, rows: number, cols: number, t: T): string {
  if (rows === 1) return t("place.column", { n: col + 1 });
  if (cols === 1) return t("place.fromTop", { n: row + 1 });
  return t("place.rowCol", { row: row + 1, col: col + 1 });
}

/** "Cube shelf 4×4, row 2, column 3"; just the shelf's name when it has a single compartment. */
export function slotTitle(slot: Slot, furniture: FurnitureConfig | undefined, t: T): string {
  if (furniture && furniture.rows * furniture.cols === 1) return slot.shelfName;
  return t("place.title", { shelf: slot.shelfName, place: slotPlace(slot, furniture, t) });
}

/** "2 × Vinyl, LP, Album": the format as Discogs describes it, joined with commas. */
export function formatLine(r: { format_name: string | null; format_qty: number | null; format_descriptions: string[] }): string {
  const parts: string[] = [];
  if (r.format_name) parts.push(r.format_qty && r.format_qty > 1 ? `${r.format_qty} × ${r.format_name}` : r.format_name);
  for (const d of r.format_descriptions ?? []) if (d && !parts.includes(d)) parts.push(d);
  return parts.join(", ");
}

/** "Miles Davis, Kind Of Blue": how a list of moves names a record. */
export function artistAndTitle(r: { artist: string; title: string }): string {
  return `${displayArtist(r.artist)}, ${r.title}`;
}

/**
 * One line of a list of moves, picked by which end is missing: a new record
 * goes in its compartment, a record pushed past the last compartment comes off
 * the shelves, and every other record goes from one compartment to another.
 */
export function moveLine(move: Move, record: string, slotName: (id: string) => string, t: T): string {
  if (move.from === null) return move.to === null ? record : t("app.moveIn", { record, to: slotName(move.to) });
  if (move.to === null) return t("app.moveOff", { record, from: slotName(move.from) });
  return t("app.moveLine", { record, from: slotName(move.from), to: slotName(move.to) });
}

/** Sections ("genre:Jazz") as the language says them: "Jazz", "Jazz and Rock", "jazz y rock". */
export function sectionNames(sections: readonly string[], locale: Locale, list: Translator["list"]): string {
  return list(sections.map((s) => genreName(locale, parseSection(s)?.value ?? s)));
}

/**
 * Why a record is off the map (offMapReasons), in words: a few for a search
 * result ("short"), or a sentence that also says what to do, for the record
 * card ("long"). The same reasons as the map's banners.
 */
export function offMapText(reason: OffMapReason, tr: Pick<Translator, "t" | "locale" | "list">, length: "short" | "long"): string {
  const { t } = tr;
  switch (reason.kind) {
    case "noShelf":
      return t(reason.media === "single" ? "search.noSinglesShelf" : reason.media === "cd" ? "search.noCdShelf" : "search.noLpShelf");
    case "outsideSections": {
      const sections = sectionNames(reason.sections, tr.locale, tr.list);
      return length === "short" ? t("search.outsideSections", { sections }) : t(`record.outsideSections.${reason.media}`, { sections });
    }
    case "noRoom":
      return t(length === "short" ? "search.notOnShelf" : "record.doesntFit");
  }
}

/**
 * The one line said aloud when a record is picked, instead of the whole card:
 * "The Best Of Bread: Living room, row 1, column 2, record 37 of 67", or why
 * it's off the map.
 */
export function recordSummary(
  record: { title: string },
  location: Pick<Location, "slot" | "indexInSlot" | "totalInSlot"> | null,
  furniture: FurnitureConfig | undefined,
  reason: OffMapReason | null,
  tr: Pick<Translator, "t" | "locale" | "list">,
): string {
  const { t } = tr;
  if (location) {
    return t("record.announce", { title: record.title, place: slotTitle(location.slot, furniture, t), index: location.indexInSlot + 1, total: location.totalInSlot });
  }
  return t("record.announceOff", { title: record.title, reason: reason ? offMapText(reason, tr, "short") : t("record.offMap") });
}
