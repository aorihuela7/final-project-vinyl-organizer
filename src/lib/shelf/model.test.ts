import { describe, expect, it } from "vitest";
import { countChanges } from "@/lib/layout";
import { localizeShelfNames } from "./localize";
import {
  buildViews,
  changeMedia,
  changeTemplate,
  computeInitial,
  demoConfig,
  drawingSize,
  drawnRecord,
  flowOrder,
  newFurniture,
  offMapCounts,
  offMapReasons,
  placementByPosition,
  placesTaken,
  prepareShelves,
  preparedAlready,
  sameShelfConfig,
  savedShelvesKey,
  relayoutMoves,
  resizeAndRename,
  type CompartmentConfig,
  withoutRemovedOptions,
  type FurnitureConfig,
  type ShelfConfig,
  type StoredRecord,
} from "./model";
import { CD_ROW_ASPECT, compartmentAspect, rowsPerCube } from "./templates";
import { shelfHolds } from "./capacity";

const blockedCells = (f: ReturnType<typeof newFurniture>) =>
  f.compartments.filter((c) => c.status === "blocked").map((c) => `${c.row}:${c.col}`).sort();

describe("CD shelves: two rows of CDs per cube", () => {
  it("gives a Kallax for CDs two compartment rows per cube, 30 CDs each (60 per cube, as before)", () => {
    const f = newFurniture("kallax_4x4", 0, "cd");
    expect(f.rows).toBe(8);
    expect(f.cols).toBe(4);
    expect(f.compartments).toHaveLength(32);
    expect(f.defaultCapacity).toBe(30);
    expect(shelfHolds(f).places).toBe(16 * 60);
  });

  it("keeps one row per cube for LPs and singles, and one row per box for CDs", () => {
    expect(newFurniture("kallax_4x4", 0, "lp").rows).toBe(4);
    expect(newFurniture("kallax_4x4", 0, "single").rows).toBe(4);
    expect(rowsPerCube("crates", "cd")).toBe(1);
    expect(newFurniture("crates", 0, "cd").rows).toBe(1);
  });

  it("draws rows of CDs low and wide; cubes square; boxes a bit wider", () => {
    expect(compartmentAspect("kallax_4x4", "cd")).toBe(CD_ROW_ASPECT);
    expect(compartmentAspect("crates", "cd")).toBe(CD_ROW_ASPECT);
    expect(compartmentAspect("kallax_4x4", "lp")).toBe(1);
    expect(compartmentAspect("record_box", "single")).toBe(1.25);
  });

  it("splits every row in two when a shelf switches to CDs, and a blocked cube blocks both of its rows", () => {
    const lp = newFurniture("kallax_4x4", 0, "lp");
    lp.compartments = lp.compartments.map((c) => (c.row === 1 && c.col === 2 ? { ...c, status: "blocked" } : c.row === 0 && c.col === 0 ? { ...c, capacity: 75 } : c));
    const cd = changeMedia(lp, "cd");
    expect(cd.media).toBe("cd");
    expect(cd.rows).toBe(8);
    expect(cd.defaultCapacity).toBe(30);
    expect(blockedCells(cd)).toEqual(["2:2", "3:2"]);
    // A capacity counted in LPs means nothing for CDs.
    expect(cd.compartments.every((c) => c.capacity === null)).toBe(true);
  });

  it("joins the rows back when a CD shelf switches to LPs: a cube is blocked only if both rows were", () => {
    const cd = newFurniture("kallax_4x4", 0, "cd");
    cd.compartments = cd.compartments.map((c) =>
      (c.row === 2 || c.row === 3) && c.col === 1 ? { ...c, status: "blocked" } : c.row === 4 && c.col === 3 ? { ...c, status: "blocked" } : c,
    );
    const lp = changeMedia(cd, "lp");
    expect(lp.rows).toBe(4);
    expect(lp.defaultCapacity).toBe(80);
    expect(blockedCells(lp)).toEqual(["1:1"]);
  });

  it("keeps a capacity changed by hand when switching between LPs and singles", () => {
    const lp = { ...newFurniture("kallax_4x4", 0, "lp"), defaultCapacity: 72 };
    expect(changeMedia(lp, "single")).toMatchObject({ media: "single", rows: 4, defaultCapacity: 72 });
    expect(changeMedia(newFurniture("kallax_4x4", 0, "lp"), "single").defaultCapacity).toBe(150);
  });

  it("never goes past 40 rows of CDs (20 rows of cubes)", () => {
    const tall = { ...newFurniture("custom", 0, "lp"), rows: 21 };
    expect(changeMedia(tall, "cd").rows).toBe(40);
  });

  it("sizes a new template for the shelf's format group", () => {
    const cd = changeTemplate(newFurniture("kallax_4x4", 0, "cd"), "tower_1x5");
    expect(cd).toMatchObject({ rows: 10, cols: 1, traversal: "columns", defaultCapacity: 30 });
    expect(changeTemplate(newFurniture("kallax_4x4", 0, "lp"), "kallax_5x5")).toMatchObject({ rows: 5, cols: 5, defaultCapacity: 80 });
  });

  it("builds the demo's CD tower with ten rows of CDs", () => {
    const studio = demoConfig().furniture.find((f) => f.media === "cd")!;
    expect(studio).toMatchObject({ template: "tower_1x5", rows: 10, cols: 1, defaultCapacity: 30 });
  });
});

describe("drawingSize", () => {
  const vinyl = (size: 7 | 10 | 12 | null) => ({ media: "vinyl", size_inches: size, format_descriptions: [] }) as unknown as StoredRecord;
  it("draws CDs as CDs and vinyl by size, 12″ when unknown and 7″ on a singles shelf", () => {
    expect(drawingSize({ media: "cd" } as unknown as StoredRecord, "cd")).toBe("cd");
    expect(drawingSize(undefined, "cd")).toBe("cd");
    expect(drawingSize(vinyl(10), "lp")).toBe(10);
    expect(drawingSize(vinyl(null), "lp")).toBe(12);
    expect(drawingSize(undefined, "single")).toBe(7);
  });
});

describe("withoutRemovedOptions", () => {
  it("drops the tag sort level and tag sections from a config saved while tags existed", () => {
    const shelf = newFurniture("kallax_4x4", 0, "lp");
    const old = {
      furniture: [{ ...shelf, section: "tag:Sunday morning" }, { ...newFurniture("tower_1x5", 1, "lp"), section: "genre:Jazz" }],
      settings: { sortLevels: ["tag", "artist"], ignoreArticles: false, slackPct: 10 },
    } as unknown as ShelfConfig;
    const clean = withoutRemovedOptions(old);
    expect(clean.settings.sortLevels).toEqual(["artist"]);
    expect(clean.furniture.map((f) => f.section)).toEqual([null, "genre:Jazz"]);
  });

  it("falls back to artist when tag was the only level, and leaves a clean config untouched", () => {
    const onlyTag = { furniture: [], settings: { sortLevels: ["tag"], ignoreArticles: false, slackPct: 10 } } as unknown as ShelfConfig;
    expect(withoutRemovedOptions(onlyTag).settings.sortLevels).toEqual(["artist"]);
    const clean = demoConfig();
    expect(withoutRemovedOptions(clean)).toBe(clean);
  });
});

describe("relayoutMoves: which records really change compartment", () => {
  const records = (n: number, group: "lp" | "single" | "cd") =>
    Array.from(
      { length: n },
      (_, i) => ({ id: `${group}${i}`, media: group === "cd" ? "cd" : "vinyl", format_group: group, artist: `Artist ${String(i).padStart(4, "0")}`, title: "T", genre: "Rock" }) as unknown as StoredRecord,
    );
  const collection = [...records(300, "lp"), ...records(13, "single"), ...records(114, "cd")];

  /** A saved config (compartments with database ids) and its placement keyed by those ids, as the signed-in app loads them. */
  function saved(config: ShelfConfig) {
    const withIds: ShelfConfig = {
      ...config,
      furniture: config.furniture.map((f) => ({ ...f, compartments: f.compartments.map((c) => ({ ...c, id: `${f.key}/${c.row}/${c.col}` })) })),
    };
    const placement = new Map<string, string>();
    for (const [recordId, position] of computeInitial(collection, config).byPosition) {
      const [sortIndex, row, col] = position.split(":").map(Number);
      const shelf = withIds.furniture.find((f) => f.sortIndex === sortIndex)!;
      placement.set(recordId, shelf.compartments.find((c) => c.row === row && c.col === col)!.id!);
    }
    return { config: withIds, placement };
  }
  const reindex = (list: FurnitureConfig[]) => list.map((f, i) => ({ ...f, sortIndex: i }));

  it("changes no record when shelves of different formats swap places", () => {
    const before = saved(demoConfig(collection));
    const [living, studio, singles] = structuredClone(before.config.furniture);
    const draft: ShelfConfig = { ...before.config, furniture: reindex([living!, singles!, studio!]) };
    const after = computeInitial(collection, draft).byPosition;
    expect(relayoutMoves(before.placement, before.config.furniture, after, draft.furniture)).toEqual([]);
    // Compared by position in the flow, every single and every CD seemed to move.
    expect(countChanges(placementByPosition(before.placement, before.config.furniture), after)).toBe(13 + 114);
  });

  it("removing the only CD shelf changes exactly its CDs, which go off the shelf", () => {
    const before = saved(demoConfig(collection));
    const draft: ShelfConfig = { ...before.config, furniture: reindex(structuredClone(before.config.furniture).filter((f) => f.media !== "cd")) };
    const moves = relayoutMoves(before.placement, before.config.furniture, computeInitial(collection, draft).byPosition, draft.furniture);
    expect(moves).toHaveLength(114);
    expect(moves.every((m) => m.recordId.startsWith("cd") && m.from !== null && m.to === null)).toBe(true);
  });

  it("counts the records that really move when two LP shelves swap places", () => {
    const a = { ...newFurniture("custom", 0, "lp", "A"), key: "a" };
    const b = { ...newFurniture("custom", 1, "lp", "B"), key: "b" };
    const one = (f: FurnitureConfig) => ({ ...f, rows: 1, cols: 1, defaultCapacity: 10, compartments: [{ row: 0, col: 0, status: "available" as const, capacity: null }] });
    const settings = { sortLevels: ["artist" as const], ignoreArticles: false, slackPct: 0 };
    const config: ShelfConfig = { furniture: [one(a), one(b)], settings };
    const lps = records(15, "lp");
    const before = computeInitial(lps, config).byPosition;
    const draft: ShelfConfig = { furniture: [{ ...one(b), sortIndex: 0 }, { ...one(a), sortIndex: 1 }], settings };
    const after = computeInitial(lps, draft).byPosition;
    // 8 records were in A and 7 in B; now the first 8 go in B and the rest in A: all 15 move.
    expect(relayoutMoves(before, config.furniture, after, draft.furniture)).toHaveLength(15);
    // By position nothing seemed to change: the first shelf still holds the first 8.
    expect(countChanges(before, after)).toBe(0);
  });

  it("counts the records a smaller capacity takes off the shelf", () => {
    const before = saved(demoConfig(collection));
    const draft = structuredClone(before.config);
    const living = draft.furniture.find((f) => f.media === "lp")!;
    living.defaultCapacity = 5;
    const moves = relayoutMoves(before.placement, before.config.furniture, computeInitial(collection, draft).byPosition, draft.furniture);
    const off = moves.filter((m) => m.to === null);
    // 14 open cubes × 5 records: 70 LPs stay on the shelf, 230 don't fit any more.
    expect(off).toHaveLength(230);
    expect(moves.every((m) => m.recordId.startsWith("lp"))).toBe(true);
  });
});

describe("resizing a shelf", () => {
  it("keeps blocked cubes and own capacities that still fit, and brings back the ones a smaller size dropped", () => {
    const living = demoConfig().furniture.find((f) => f.media === "lp")!;
    living.compartments = living.compartments.map((c) => (c.row === 3 && c.col === 0 ? { ...c, capacity: 60 } : c));
    // Down to one row: the turntable cubes (row 2) and the capacity in row 4 are dropped…
    const small = resizeAndRename(living, 1, 4);
    expect(small.name).toBe(living.name);
    expect(blockedCells(small)).toEqual([]);
    const dropped = new Map<string, CompartmentConfig>(living.compartments.filter((c) => c.row >= 1).map((c) => [`${c.row}:${c.col}`, c]));
    // …and growing back with what was dropped restores them.
    const back = resizeAndRename(small, 4, 4, dropped);
    expect(blockedCells(back)).toEqual(["1:1", "1:2"]);
    expect(back.compartments.find((c) => c.row === 3 && c.col === 0)?.capacity).toBe(60);
    // Without it, the new compartments are open, with the shelf's capacity.
    expect(blockedCells(resizeAndRename(small, 4, 4))).toEqual([]);
  });

  it("renames a shelf whose name carries its size", () => {
    const tower = newFurniture("tower_1x5", 0, "lp");
    expect(resizeAndRename(tower, 5, 3).name).toBe("Tower 3×5");
  });
});

describe("offMapCounts: why records are off the map", () => {
  const records = (n: number, group: "lp" | "single" | "cd", genre = "Rock") =>
    Array.from({ length: n }, (_, i) => ({ id: `${group}${genre}${i}`, media: group === "cd" ? "cd" : "vinyl", format_group: group, artist: `A${i}`, title: "T", genre }) as unknown as StoredRecord);

  it("tells no shelf for the format, no shelf outside the sections, and no room apart", () => {
    const rock = { ...newFurniture("custom", 0, "lp", "Rock shelf"), rows: 1, cols: 1, defaultCapacity: 10, section: "genre:Rock" };
    rock.compartments = [{ row: 0, col: 0, status: "available", capacity: null }];
    const config: ShelfConfig = { furniture: [rock], settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 0 } };
    const collection = [...records(14, "lp", "Rock"), ...records(5, "lp", "Jazz"), ...records(3, "cd")];
    const views = buildViews(collection, config, computeInitial(collection, config).layout.placement);
    const [lp, , cd] = offMapCounts(collection, views);
    expect(lp).toEqual({ media: "lp", noShelf: 0, outsideSections: 5, sections: ["genre:Rock"], noRoom: 4 });
    expect(cd).toEqual({ media: "cd", noShelf: 3, outsideSections: 0, sections: [], noRoom: 0 });
  });

  it("tells each record's reason the same way, and nothing for a record on the map", () => {
    const rock = { ...newFurniture("custom", 0, "lp", "Rock shelf"), rows: 1, cols: 1, defaultCapacity: 10, section: "genre:Rock" };
    rock.compartments = [{ row: 0, col: 0, status: "available", capacity: null }];
    const config: ShelfConfig = { furniture: [rock], settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 0 } };
    const collection = [...records(14, "lp", "Rock"), ...records(5, "lp", "Jazz"), ...records(3, "cd")];
    const views = buildViews(collection, config, computeInitial(collection, config).layout.placement);
    const reasonOf = offMapReasons(views);
    const kinds = new Map<string, number>();
    for (const r of collection) {
      const reason = reasonOf(r);
      const kind = reason?.kind ?? "onMap";
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    expect(Object.fromEntries(kinds)).toEqual({ onMap: 10, noRoom: 4, outsideSections: 5, noShelf: 3 });
    expect(reasonOf(collection.find((r) => r.genre === "Jazz")!)).toEqual({ kind: "outsideSections", media: "lp", sections: ["genre:Rock"] });
    expect(reasonOf(collection.find((r) => r.media === "cd")!)).toEqual({ kind: "noShelf", media: "cd" });
  });

  it("calls records that don't fit \"no room\" when a shelf without a section takes the rest", () => {
    const rock = { ...newFurniture("custom", 0, "lp", "Rock shelf"), rows: 1, cols: 1, defaultCapacity: 2, section: "genre:Rock" };
    rock.compartments = [{ row: 0, col: 0, status: "available", capacity: null }];
    const rest = { ...newFurniture("custom", 1, "lp", "Rest"), rows: 1, cols: 1, defaultCapacity: 2, section: null };
    rest.compartments = [{ row: 0, col: 0, status: "available", capacity: null }];
    const config: ShelfConfig = { furniture: [rock, rest], settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 0 } };
    const collection = [...records(3, "lp", "Rock"), ...records(3, "lp", "Jazz")];
    const views = buildViews(collection, config, computeInitial(collection, config).layout.placement);
    const reasonOf = offMapReasons(views);
    expect(collection.map((r) => reasonOf(r)?.kind ?? "onMap").filter((k) => k !== "onMap")).toEqual(["noRoom", "noRoom"]);
  });
});

describe("sameShelfConfig: does a draft differ from what's saved", () => {
  it("ignores database ids, local keys, and the order compartments are listed in", () => {
    const saved = demoConfig();
    const copy = structuredClone(saved);
    copy.furniture = copy.furniture.map((f, i) => ({ ...f, key: `db-${i}`, compartments: [...f.compartments].reverse().map((c) => ({ ...c, id: `c-${c.row}-${c.col}` })) }));
    expect(sameShelfConfig(saved, copy)).toBe(true);
  });

  it("notices a blocked cube, a capacity, a name, the shelf order, and the sort settings", () => {
    const saved = demoConfig();
    const edit = (change: (c: ShelfConfig) => void) => {
      const c = structuredClone(saved);
      change(c);
      return sameShelfConfig(saved, c);
    };
    expect(edit((c) => (c.furniture[0]!.compartments[0]!.status = "blocked"))).toBe(false);
    expect(edit((c) => (c.furniture[0]!.compartments[0]!.capacity = 60))).toBe(false);
    expect(edit((c) => (c.furniture[1]!.name = "Hallway"))).toBe(false);
    expect(edit((c) => ([c.furniture[0]!.sortIndex, c.furniture[1]!.sortIndex] = [1, 0]))).toBe(false);
    expect(edit((c) => (c.settings.sortLevels = ["genre", "artist"]))).toBe(false);
    expect(edit((c) => (c.settings.slackPct = 15))).toBe(false);
  });
});

describe("prepareShelves: room for a format from \"Add a new record\" or the map", () => {
  const names = { cube: "Cube shelf", single: "Singles", cd: "CD shelf" };

  it("adds a singles box after the other shelves, with a unique name, and points to it", () => {
    const base = demoConfig().furniture.filter((f) => f.media !== "single");
    const result = prepareShelves(base, "add", "single", 14, names);
    expect(result.kind).toBe("add");
    expect(result.furniture).toHaveLength(base.length + 1);
    const added = result.furniture.find((f) => f.key === result.key)!;
    expect(added).toMatchObject({ media: "single", template: "record_box", sortIndex: base.length, name: "Singles" });
    // The shelves that were there are untouched copies.
    expect(result.furniture.slice(0, base.length)).toEqual(base);
    expect(result.furniture[0]).not.toBe(base[0]);
  });

  it("grows the format's last shelf, and says it added one when growing past 20 columns needs it", () => {
    const tower = { ...newFurniture("tower_1x5", 0, "cd", "Studio"), key: "studio" };
    const grown = prepareShelves([tower], "grow", "cd", 400, names);
    expect(grown).toMatchObject({ kind: "grow", key: "studio" });
    expect(grown.furniture[0]!.cols).toBeGreaterThan(1);
    const huge = prepareShelves([tower], "grow", "cd", 20_000, names);
    expect(huge.kind).toBe("add");
    expect(huge.furniture.find((f) => f.key === "studio")!.cols).toBe(20);
  });

  it("adds a shelf when asked to grow a format that has none", () => {
    expect(prepareShelves([], "grow", "lp", 10, names)).toMatchObject({ kind: "add", furniture: [{ media: "lp", sortIndex: 0 }] });
  });
});

describe("flowOrder: the numbers in the builder's drawing", () => {
  const open = (row: number, col: number): CompartmentConfig => ({ row, col, status: "available", capacity: null });
  const shelf = (traversal: "rows" | "columns", compartments: CompartmentConfig[]): FurnitureConfig => ({
    ...newFurniture("custom", 0, "lp", "Bench"),
    rows: 2,
    cols: 2,
    traversal,
    compartments,
  });

  it("numbers open compartments row by row, skipping blocked ones", () => {
    const f = shelf("rows", [open(0, 0), { ...open(0, 1), status: "blocked" }, open(1, 0), open(1, 1)]);
    expect([...flowOrder(f)]).toEqual([
      ["0:0", 1],
      ["1:0", 2],
      ["1:1", 3],
    ]);
  });

  it("goes down each column first when records flow by columns", () => {
    const f = shelf("columns", [open(0, 0), open(0, 1), open(1, 0), open(1, 1)]);
    expect(flowOrder(f).get("1:0")).toBe(2);
    expect(flowOrder(f).get("0:1")).toBe(3);
  });

  it("counts a compartment missing from the list as open, as the layout does", () => {
    expect(flowOrder(shelf("rows", [])).size).toBe(4);
  });
});

describe("savedShelvesKey: what unsaved edits are tied to", () => {
  it("changes when the saved shelves or settings change, even with the same keys (the browser demo's Undo)", () => {
    const saved = demoConfig();
    const byYear = { ...saved, settings: { ...saved.settings, sortLevels: ["year" as const] } };
    expect(savedShelvesKey(byYear)).not.toBe(savedShelvesKey(saved));
    const smaller = structuredClone(saved);
    smaller.furniture[0]!.defaultCapacity = 70;
    expect(savedShelvesKey(smaller)).not.toBe(savedShelvesKey(saved));
    // Saved again with new keys (signed in): another base too.
    const rekeyed = { ...saved, furniture: saved.furniture.map((f) => ({ ...f, key: `db-${f.key}` })) };
    expect(savedShelvesKey(rekeyed)).not.toBe(savedShelvesKey(saved));
    expect(savedShelvesKey(null)).toBeNull();
  });

  it("stays the same across a language switch, which only renames automatic names", () => {
    const saved = demoConfig();
    expect(savedShelvesKey(localizeShelfNames(saved, "pt"))).toBe(savedShelvesKey(saved));
  });
});

describe("preparedAlready: pressing \"Add a … shelf\" or \"Make the shelf bigger\" again", () => {
  const names = { cube: "Cube shelf", single: "Singles", cd: "CD shelf" };

  it("opens the singles shelf the edits already added instead of adding another", () => {
    const saved = demoConfig().furniture.filter((f) => f.media !== "single");
    expect(preparedAlready(saved, saved, "add", "single", 14)).toBeNull();
    const first = prepareShelves(saved, "add", "single", 14, names);
    expect(preparedAlready(first.furniture, saved, "add", "single", 14)).toEqual({ key: first.key, kind: "add" });
    expect(first.furniture.filter((f) => f.media === "single")).toHaveLength(1);
  });

  it("opens the shelf the edits already made bigger instead of growing it again", () => {
    const saved = demoConfig().furniture;
    const living = saved.find((f) => f.media === "lp")!;
    // 14 open cubes of 80: 1,120 LPs. 1,151 need about 1,382 places.
    expect(preparedAlready(saved, saved, "grow", "lp", 1151)).toBeNull();
    const grown = prepareShelves(saved, "grow", "lp", 1151, names);
    expect(grown.furniture.find((f) => f.key === living.key)).toMatchObject({ cols: 5, rows: 4 });
    expect(preparedAlready(grown.furniture, saved, "grow", "lp", 1151)).toEqual({ key: living.key, kind: "grow" });
    // Grown by one column although the room was there (a record would fall off): it opens again too.
    const once = prepareShelves(saved, "grow", "lp", 500, names);
    expect(preparedAlready(once.furniture, saved, "grow", "lp", 500)).toEqual({ key: living.key, kind: "grow" });
    // Edits that took room away need it grown for real.
    const smaller = structuredClone(grown.furniture);
    smaller.find((f) => f.key === living.key)!.defaultCapacity = 40;
    expect(preparedAlready(smaller, saved, "grow", "lp", 1151)).toBeNull();
  });

  it("says a shelf was added when growing needed one past 20 columns", () => {
    const tower = { ...newFurniture("tower_1x5", 0, "cd", "Studio"), key: "studio" };
    const huge = prepareShelves([tower], "grow", "cd", 20_000, names);
    expect(preparedAlready(huge.furniture, [tower], "grow", "cd", 20_000)).toEqual({ key: huge.key, kind: "add" });
  });
});

describe("drawnRecord: a record as every compartment drawing gets it", () => {
  const box = { id: "b", media: "vinyl", format_group: "lp", format_qty: 3, artist: "A", title: "T" } as unknown as StoredRecord;

  it("takes its discs' places with thickness by format, and is hollow while taken out", () => {
    expect(drawnRecord("b", box, "lp", true)).toEqual({ id: "b", size: 12, out: false, places: 3 });
    expect(drawnRecord("b", box, "lp", false).places).toBe(1);
    expect(drawnRecord("b", { ...box, temp_location_id: "loc-1" }, "lp", true).out).toBe(true);
    expect(drawnRecord("x", undefined, "single", true)).toEqual({ id: "x", size: 7, out: false, places: 1 });
  });

  it("counts a compartment by places, as its badge does on the map and in the compartment view", () => {
    // 60 records, 15 of them double albums: 75 places.
    const drawing = Array.from({ length: 60 }, (_, i) => drawnRecord(`r${i}`, { ...box, format_qty: i < 15 ? 2 : 1 }, "lp", true));
    expect(drawing).toHaveLength(60);
    expect(placesTaken(drawing)).toBe(75);
  });
});
