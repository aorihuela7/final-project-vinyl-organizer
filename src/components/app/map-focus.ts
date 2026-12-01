/**
 * Moving focus around the map, shared by the owner's app and a shared shelf:
 * the rail's jumps, a pick made with the keyboard, and the way back to the search.
 */
import { scrollBehavior } from "@/lib/motion";

/**
 * Brings a compartment of the map into view and gives it focus without a
 * second scroll, so Tab goes on from there and screen readers read its range.
 */
export function jumpToSlot(slotId: string) {
  const cell = document.querySelector<HTMLElement>(`[data-map] [data-slot="${CSS.escape(slotId)}"]`);
  if (!cell) return;
  cell.scrollIntoView({ block: "center", behavior: scrollBehavior() });
  cell.querySelector<HTMLElement>('[role="button"]')?.focus({ preventScroll: true });
}

/** A compartment's button on the map, or null when the compartment isn't drawn. */
export function slotButton(slotId: string | null | undefined): HTMLElement | null {
  if (!slotId) return null;
  return document.querySelector<HTMLElement>(`[data-map] [data-slot="${CSS.escape(slotId)}"] [role="button"]`);
}

/**
 * After a pick made with the keyboard: the record card's heading gets focus
 * once the card is drawn (two frames later, after a sheet that closed has
 * given focus back), without scrolling the page away from the map.
 */
export function focusRecordCard() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-record-card] [data-card-heading]")?.focus({ preventScroll: true })),
  );
}

/** Back to the collection search (Escape in the record card next to the map). */
export function focusSearch() {
  // The collection search field (the app's, or a guest's), marked data-collection-search.
  document.querySelector<HTMLElement>("[data-collection-search]")?.focus();
}

/**
 * After the map is generated from Shelves & order: focus goes to the Map tab,
 * at the top of the page next to the notice that says what changed, once the
 * map is drawn (two frames later, after the confirmation sheet has closed).
 */
export function focusMapTab() {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-view-tab="map"]')?.focus()));
}
