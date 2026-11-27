import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, newFurniture, type ShelfConfig } from "./model";
import { removeShelf, restoreShelf, setupRows, type EditsWithRemoved } from "./removed-rows";

/** Shelves named A, B, C… in that flow order, with no removed ones yet. */
function edits(names: string[]): EditsWithRemoved {
  const config: ShelfConfig = { furniture: names.map((name, i) => ({ ...newFurniture("tower_1x5", i, "lp", name), key: name })), settings: DEFAULT_SETTINGS };
  return { config, removed: [] };
}

/** The rows on screen: shelf names, and removed ones in parentheses. */
const screen = (e: EditsWithRemoved) => setupRows(e.config.furniture, e.removed).map((r) => (r.kind === "shelf" ? r.shelf.name : `(${r.entry.shelf.name})`));
/** The order records flow through the shelves. */
const flow = (e: EditsWithRemoved) => [...e.config.furniture].sort((a, b) => a.sortIndex - b.sortIndex).map((f) => f.name);

describe("removed shelves in Shelves & order", () => {
  it("stay where their card was, even when one above them is removed later", () => {
    let e = edits(["A", "B", "C", "D"]);
    e = removeShelf(e, "C");
    e = removeShelf(e, "A");
    // Before, C's row slid below D, and undoing it put C after D in the flow.
    expect(screen(e)).toEqual(["(A)", "B", "(C)", "D"]);
    e = restoreShelf(e, "C");
    expect(screen(e)).toEqual(["(A)", "B", "C", "D"]);
    expect(flow(e)).toEqual(["B", "C", "D"]);
    e = restoreShelf(e, "A");
    expect(flow(e)).toEqual(["A", "B", "C", "D"]);
    expect(e.removed).toEqual([]);
  });

  it("come back in their place after any mix of removing and undoing", () => {
    // A fixed seed: the same sequences on every run.
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const names = ["A", "B", "C", "D", "E", "F"];
    for (let run = 0; run < 500; run++) {
      let e = edits(names);
      for (let step = 0; step < 10; step++) {
        const shelves = flow(e);
        if (e.removed.length > 0 && (shelves.length === 0 || random(2) === 0)) e = restoreShelf(e, e.removed[random(e.removed.length)]!.shelf.key);
        else e = removeShelf(e, shelves[random(shelves.length)]!);
        // The rows on screen always keep the original order.
        expect(screen(e).map((n) => n.replace(/[()]/g, ""))).toEqual(names);
      }
      while (e.removed.length > 0) e = restoreShelf(e, e.removed[0]!.shelf.key);
      expect(flow(e)).toEqual(names);
    }
  });

  it("come back with a name no other shelf has", () => {
    let e = removeShelf(edits(["A", "B"]), "A");
    e = { ...e, config: { ...e.config, furniture: e.config.furniture.map((f) => ({ ...f, name: "A" })) } };
    expect(flow(restoreShelf(e, "A"))).toEqual(["A (2)", "A"]);
  });
});
