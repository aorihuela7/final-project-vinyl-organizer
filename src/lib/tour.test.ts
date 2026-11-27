import { describe, expect, it } from "vitest";
import { buildIndex, initialLayout, traverse, type LayoutRecord, type ShelfMedia, type SortSettings } from "@/lib/layout";
import { numbered, rec, shelf } from "@/lib/layout/test-helpers";
import type { MediaView } from "@/lib/shelf/model";
import { helpBeforeMap, helpHref, tourSample, tourSelection, tourStepIds } from "./tour";

const settings: SortSettings = { levels: ["artist"], ignoreArticles: false };

/** One shelf of four compartments for a format group, laid out like the app does. */
function view(media: ShelfMedia, records: LayoutRecord[], capacity = 10): MediaView {
  const shelves = [shelf({ rows: 1, cols: 4, defaultCapacity: capacity, media })];
  const { placement } = initialLayout(records, shelves, settings, 0);
  return { media, index: buildIndex(records, placement, traverse(shelves, media), settings), unplaced: [] };
}

const cds = (n: number) => Array.from({ length: n }, (_, i) => rec(`C${i}`, { id: `cd-${i}`, media: "cd" }));

describe("helpHref", () => {
  it("runs the tour in place on the app and on a shared shelf, so a guest never leaves it", () => {
    expect(helpHref("/app", { signedOut: true, hasLocalDemo: false })).toBeNull();
    expect(helpHref("/s/7Xrh-25Yejesq3C-XTKORA", { signedOut: true, hasLocalDemo: false })).toBeNull();
    expect(helpHref("/s/7Xrh-25Yejesq3C-XTKORA", { signedOut: false, hasLocalDemo: true })).toBeNull();
  });

  it("sends a signed-out visitor with nothing in this browser to the tour on the demo", () => {
    expect(helpHref("/", { signedOut: true, hasLocalDemo: false })).toBe("/app?start=demo&tour=1");
    expect(helpHref("/sign-in", { signedOut: true, hasLocalDemo: false })).toBe("/app?start=demo&tour=1");
  });

  it("opens the app with the tour for a visitor with a demo, or anyone signed in (never asking to replace a collection)", () => {
    expect(helpHref("/", { signedOut: true, hasLocalDemo: true })).toBe("/app?tour=1");
    expect(helpHref("/", { signedOut: false, hasLocalDemo: false })).toBe("/app?tour=1");
    expect(helpHref("/", { signedOut: false, hasLocalDemo: true })).toBe("/app?tour=1");
  });
});

describe("helpBeforeMap", () => {
  it("runs the tour on the demo for a visitor without an account on the first screen", () => {
    expect(helpBeforeMap({ mode: "local", screen: "onboarding" })).toBe("demo");
  });

  it("waits for the shelf otherwise: never the demo into an account, never over an import or a question", () => {
    expect(helpBeforeMap({ mode: "remote", screen: "onboarding" })).toBe("wait");
    expect(helpBeforeMap({ mode: "remote", screen: "importing" })).toBe("wait");
    expect(helpBeforeMap({ mode: "remote", screen: "confirmReplace" })).toBe("wait");
    expect(helpBeforeMap({ mode: "local", screen: "loading" })).toBe("wait");
    expect(helpBeforeMap({ mode: "local", screen: "error" })).toBe("wait");
    expect(helpBeforeMap({ mode: null, screen: "onboarding" })).toBe("wait");
  });
});

describe("tourStepIds", () => {
  it("opens the record right after search, so the rail's marker is there when the rail is explained", () => {
    expect(tourStepIds("owner", true)).toEqual(["search", "record", "rail", "compartment", "add", "setup", "done"]);
  });

  it("skips the record and the rail on an empty map", () => {
    expect(tourStepIds("owner", false)).toEqual(["search", "compartment", "add", "setup", "done"]);
  });

  it("gives guests the steps they can use: no adding records, no Shelves & order", () => {
    expect(tourStepIds("guest", true)).toEqual(["search", "record", "rail", "compartment", "done"]);
    expect(tourStepIds("guest", false)).toEqual(["search", "compartment", "done"]);
  });
});

describe("tourSample", () => {
  it("takes the middle record of the first format group on the map, with its compartment", () => {
    const lps = numbered(5);
    const views = [view("lp", lps), view("single", []), view("cd", cds(3))];
    const sample = tourSample(views, ["lp", "single", "cd"]);
    expect(sample).toEqual({ id: "A-2", media: "lp", slotId: views[0]!.index.slotOf.get("A-2")!.id });
  });

  it("follows the user's order of shelves and skips groups without records", () => {
    const views = [view("lp", numbered(5)), view("single", []), view("cd", cds(3))];
    expect(tourSample(views, ["cd", "lp", "single"])?.id).toBe("cd-1");
    expect(tourSample(views, ["single", "lp", "cd"])?.id).toBe("A-2");
  });

  it("picks a record that's on the map when the collection doesn't fit", () => {
    // Four places for ten records: only the first four are placed.
    const views = [view("lp", numbered(10, "B"), 1)];
    const sample = tourSample(views, ["lp"]);
    expect(views[0]!.index.sorted).toHaveLength(4);
    expect(sample?.id).toBe("B-2");
    expect(views[0]!.index.positionOf.has(sample!.id)).toBe(true);
  });

  it("is null on an empty map", () => {
    expect(tourSample([view("lp", []), view("cd", [])], ["lp", "single", "cd"])).toBeNull();
  });
});

describe("tourSelection", () => {
  it("marks the example from the record step through the compartment step, and opens it only in the record step", () => {
    expect(tourSelection("search", "s")).toEqual({ found: null, open: null });
    expect(tourSelection("record", "s")).toEqual({ found: "s", open: "s" });
    expect(tourSelection("rail", "s")).toEqual({ found: "s", open: null });
    expect(tourSelection("compartment", "s")).toEqual({ found: "s", open: null });
    for (const step of ["add", "setup", "done"] as const) expect(tourSelection(step, "s")).toEqual({ found: null, open: null });
  });

  it("shows nothing before the first step and on an empty map", () => {
    expect(tourSelection(null, "s")).toEqual({ found: null, open: null });
    expect(tourSelection("record", null)).toEqual({ found: null, open: null });
  });
});
