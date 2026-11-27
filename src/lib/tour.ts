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
