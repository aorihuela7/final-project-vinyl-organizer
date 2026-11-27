/**
 * The guided tour and Help, without React: where Help goes from each page,
 * which steps run, and which record the tour shows as its example. Type
 * imports only, so the header can use it without loading the shelf code.
 */
import type { ShelfMedia } from "@/lib/layout";
import type { MediaView } from "@/lib/shelf/model";

/** Help in the header asks the page it's on to run the tour (the app, or a shared shelf). */
export const START_TOUR_EVENT = "ro:start-tour";

/**
 * Where Help goes from a page, or null to run the tour right there: on the
 * app, and on a shared shelf (a guest never leaves the shelf they were sent).
 * From anywhere else the tour runs on the app; a visitor who is signed out
 * and has no demo in this browser gets it on the demo at once, instead of a
 * first screen that says the tour comes later.
 */
export function helpHref(pathname: string, visitor: { signedOut: boolean; hasLocalDemo: boolean }): string | null {
  if (pathname === "/app" || pathname.startsWith("/s/")) return null;
  return visitor.signedOut && !visitor.hasLocalDemo ? "/app?start=demo&tour=1" : "/app?tour=1";
}

/**
 * What Help does on the app before there's a map. A visitor without an
 * account on the first screen gets the tour on the demo at once, as from the
 * landing page. Otherwise the tour waits for the shelf: Help never imports the
 * demo into an account, and never interrupts an import or a question.
 */
export function helpBeforeMap(app: { mode: "local" | "remote" | null; screen: string }): "demo" | "wait" {
  return app.mode === "local" && app.screen === "onboarding" ? "demo" : "wait";
}

export type TourStepId = "search" | "record" | "rail" | "compartment" | "add" | "setup" | "done";

/**
 * The tour's steps in order. The record comes right after search, so its
 * compartment's outline and the rail's marker are on screen when the rail and
 * the compartments are explained. An empty map has no record to open and no
 * rail; guests can't add records or change the shelves.
 */
export function tourStepIds(who: "owner" | "guest", hasRecords: boolean): TourStepId[] {
  const all: TourStepId[] =
    who === "owner" ? ["search", "record", "rail", "compartment", "add", "setup", "done"] : ["search", "record", "rail", "compartment", "done"];
  return hasRecords ? all : all.filter((id) => id !== "record" && id !== "rail");
}

export type TourSample = { id: string; media: ShelfMedia; slotId: string };

/**
 * The record the tour opens as its example: the middle one of the first
 * format group on the map (in the user's order of shelves) with records on
 * it, so the rail's marker sits well inside the rail. Null on an empty map.
 */
export function tourSample(views: readonly MediaView[], mediaOrder: readonly ShelfMedia[]): TourSample | null {
  for (const media of mediaOrder) {
    const index = views.find((v) => v.media === media)?.index;
    const record = index?.sorted[Math.floor(index.sorted.length / 2)];
    const slot = record ? index.slotOf.get(record.id) : undefined;
    if (record && slot) return { id: record.id, media, slotId: slot.id };
  }
  return null;
}

/**
 * What the map shows while the tour runs: the example record, marked from the
 * record step through the compartment step and open only in the record step.
 * The user's own selection is never changed, so it's back when the tour ends.
 */
export function tourSelection(step: TourStepId | null, sampleId: string | null): { found: string | null; open: string | null } {
  const shown = step === "record" || step === "rail" || step === "compartment";
  return { found: shown ? sampleId : null, open: step === "record" ? sampleId : null };
}

/** A box on screen, in px: the element a step points at (with its padding), or the viewport. */
export type ScreenBox = { top: number; left: number; width: number; height: number };

/** Where the tour's popover goes: px from the viewport's top (or bottom) and left; centered when a step points at nothing. */
export type PopoverPlace = { top: number; left: number; width: number } | { bottom: number; left: number; width: number } | "center";

/** About how tall the popover is (its band, two or three lines of text, its buttons), and the gaps around it. */
const POPOVER_HEIGHT = 220;
const GAP = 12;
const EDGE = 16;

/**
 * Where the popover goes for a step: below the element when there's room,
 * otherwise above it. An element too tall for either (the record card next to
 * the map) gets the popover beside it, on the side with more room, so it
 * covers nothing of the card; only without room beside either (a phone)
 * does it sit low over the element, as before.
 */
export function popoverPlace(target: ScreenBox | null, viewport: { width: number; height: number }): PopoverPlace {
  if (!target) return "center";
  const { width: vw, height: vh } = viewport;
  const width = Math.min(340, vw - EDGE * 2);
  const roomBelow = vh - (target.top + target.height) > POPOVER_HEIGHT + 10;
  const roomAbove = target.top >= POPOVER_HEIGHT + 10;
  if (!roomBelow && !roomAbove) {
    const leftRoom = target.left - GAP - EDGE;
    const rightRoom = vw - (target.left + target.width) - GAP - EDGE;
    if (Math.max(leftRoom, rightRoom) >= width) {
      const top = Math.max(EDGE, Math.min(target.top, vh - POPOVER_HEIGHT - EDGE));
      const left = leftRoom >= rightRoom ? target.left - GAP - width : target.left + target.width + GAP;
      return { top, left, width };
    }
  }
  const left = Math.min(Math.max(EDGE, target.left + target.width / 2 - width / 2), vw - width - EDGE);
  return roomBelow || !roomAbove
    ? { top: Math.min(target.top + target.height + GAP, vh - POPOVER_HEIGHT), left, width }
    : { bottom: vh - target.top + GAP, left, width };
}
