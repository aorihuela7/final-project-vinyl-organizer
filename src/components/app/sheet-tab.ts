/**
 * Where focus is in a sheet, as Tab sees it: outside it (what had focus went
 * away), on the panel itself, on its first or last tabbable element (or the
 * only one), on something the app focused (a card's heading, a message)
 * before the first or after the last, or anywhere in between.
 */
export type SheetSpot = "outside" | "panel" | "only" | "first" | "last" | "before" | "after" | "between";

/**
 * Where Tab, or Shift+Tab (`back`), takes focus so it stays in the sheet: its
 * first or last tabbable element, or null when the browser's next one is
 * already inside.
 */
export function sheetTab(spot: SheetSpot, back: boolean): "first" | "last" | null {
  if (spot === "outside") return back ? "last" : "first";
  if (spot === "only") return "first";
  if (back) return spot === "first" || spot === "panel" || spot === "before" ? "last" : null;
  return spot === "last" || spot === "after" ? "first" : null;
}
