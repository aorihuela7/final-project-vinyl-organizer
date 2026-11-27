import { describe, expect, it } from "vitest";
import { groupFills, shelfHolds } from "./capacity";
import { newFurniture } from "./model";

describe("shelfHolds", () => {
  it("counts available compartments, blocked ones, and per-compartment capacity", () => {
    const f = newFurniture("kallax_4x4", 0, "lp");
    expect(shelfHolds(f)).toEqual({ places: 1280, open: 16, blocked: 0, overrides: 0 });
    f.compartments[5] = { ...f.compartments[5]!, status: "blocked" };
    f.compartments[6] = { ...f.compartments[6]!, status: "blocked" };
    f.compartments[0] = { ...f.compartments[0]!, capacity: 60 };
    expect(shelfHolds(f)).toEqual({ places: 14 * 80 - 20, open: 14, blocked: 2, overrides: 1 });
  });
});

describe("groupFills", () => {
  const many = (n: number, media: "lp" | "single" | "cd", genre: string | null = "Rock") => Array.from({ length: n }, () => ({ media, genre, places: 1 }));

  it("reports how full each format group would be, and how many won't fit with the free space", () => {
    const lp = newFurniture("kallax_4x4", 0, "lp");
    const singles = newFurniture("record_box", 1, "single");
    const fills = groupFills([lp, singles], [...many(1392, "lp"), ...many(157, "single")], 10);
    expect(fills).toEqual([
      { media: "lp", records: 1392, places: 1280, pct: 109, usable: 1152, wontFit: 240, noShelf: 0, sections: [] },
      { media: "single", records: 157, places: 300, pct: 52, usable: 270, wontFit: 0, noShelf: 0, sections: [] },
    ]);
  });

  it("shows a group with records but no shelf as having no shelf, not as not fitting, and hides groups with neither", () => {
    const fills = groupFills([newFurniture("kallax_4x4", 0, "lp")], [...many(100, "lp"), ...many(12, "single")], 10);
    expect(fills.map((f) => f.media)).toEqual(["lp", "single"]);
    expect(fills[1]).toMatchObject({ records: 0, places: 0, pct: 0, wontFit: 0, noShelf: 12 });
  });

  it("counts places, not records, with thickness by format", () => {
    const fills = groupFills([newFurniture("record_box", 0, "single")], [{ media: "single", genre: null, places: 2 }, { media: "single", genre: null, places: 1 }], 0);
    expect(fills[0]).toMatchObject({ records: 3, places: 300, pct: 1 });
  });

  it("knows sections: records outside them have no shelf when every shelf has one, and each section fills on its own", () => {
    const rock = { ...newFurniture("kallax_4x4", 0, "lp"), section: "genre:Rock" };
    const records = [...many(400, "lp", "Rock"), ...many(448, "lp", "Jazz"), ...many(23, "lp", null)];
    expect(groupFills([rock], records, 10)[0]).toMatchObject({ records: 400, places: 1280, pct: 31, wontFit: 0, noShelf: 471, sections: ["genre:Rock"] });

    // With a shelf for everything else, every record has a place, but Jazz overflows its small tower.
    const tower = { ...newFurniture("tower_1x5", 1, "lp"), section: "genre:Jazz" };
    const rest = newFurniture("kallax_4x4", 2, "lp");
    const fill = groupFills([rock, tower, rest], records, 10)[0]!;
    // The tower holds 5 × 80 = 400, 360 with the free space: 88 Jazz records won't fit.
    expect(fill).toMatchObject({ records: 871, noShelf: 0, sections: [], wontFit: 88 });
  });
});
