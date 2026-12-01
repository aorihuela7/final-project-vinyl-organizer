import { describe, expect, it } from "vitest";
import type { Placement } from "@/lib/layout";
import { computeInitial, newFurniture, relayoutMoves, resizeFurniture, type ShelfConfig, type StoredRecord } from "./model";
import { placeNewRecords } from "./place-new";
import { planRecompute, recomputeLocal, recomputeRemote, restoredPlacement, saveLanded, undoLocal, undoMoves, type MapState, type RecomputeEvent } from "./recompute";

const lp = (id: string, artist: string, year = 1970) =>
  ({ id, media: "vinyl", format_group: "lp", artist, title: "T", year, genre: "Rock", format_qty: 1 }) as unknown as StoredRecord;
const lps = (n: number, prefix = "r") => Array.from({ length: n }, (_, i) => lp(`${prefix}${i}`, `Artist ${String(i).padStart(4, "0")}`, 1960 + ((i * 7) % 40)));

/** A cube shelf for LPs, `cols` × `rows`, `capacity` records per cube, no free space. */
function shelves(cols: number, rows: number, capacity: number): ShelfConfig {
  const f = resizeFurniture(newFurniture("custom", 0, "lp", "Den"), rows, cols);
  return { furniture: [{ ...f, defaultCapacity: capacity }], settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 0 } };
}

/** The signed-in database, as far as the shelves go. */
type Db = MapState & { saves: number; events: RecomputeEvent[] };

/** What save_setup does: every shelf inserted again with a new key (and new compartment ids), placements by position. */
function saveSetup(db: Db, config: ShelfConfig, target: ReadonlyMap<string, string>, event: RecomputeEvent) {
  db.saves++;
  const stamp = `save${db.saves}`;
  const furniture = config.furniture.map((f) => ({
    ...structuredClone(f),
    key: `${stamp}-${f.sortIndex}`,
    compartments: f.compartments.map((c) => ({ ...c, id: `${stamp}-${f.sortIndex}/${c.row}/${c.col}` })),
  }));
  const placement: Placement = new Map();
  for (const [recordId, position] of target) {
    const [sortIndex, row, col] = position.split(":").map(Number);
    const id = furniture.find((f) => f.sortIndex === sortIndex)?.compartments.find((c) => c.row === row && c.col === col)?.id;
    if (id) placement.set(recordId, id);
  }
  db.config = { settings: structuredClone(config.settings), furniture };
  db.placement = placement;
  db.events.push(event);
}

/** loadRemote: a fresh copy of what's saved. */
const loadFrom = (db: Db) => async (): Promise<MapState> => ({ records: db.records, config: structuredClone(db.config), placement: new Map(db.placement) });

/** A signed-in account with `records` laid out on `config`, and the map on screen as the app loaded it. */
async function account(records: StoredRecord[], config: ShelfConfig) {
  const db: Db = { records, config: null, placement: new Map(), saves: 0, events: [] };
  saveSetup(db, config, computeInitial(records, config).byPosition, { kind: "initial", moves: [], movedCount: 0 });
  return { db, onScreen: await loadFrom(db)() };
}

/** The shelves on screen with fewer records per cube: the draft Shelves & order edits (it keeps the saved keys). */
function smallerCubes(onScreen: MapState, capacity: number): ShelfConfig {
  const draft = structuredClone(onScreen.config!);
  draft.furniture[0]!.defaultCapacity = capacity;
  return draft;
}

const never = () => new Promise<never>(() => {});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Generate map signed in: a save whose answer never arrives", () => {
  const records = lps(150);

  it("counts as saved once the shelves on the server are the ones sent, with the real number of moves", async () => {
    const { db, onScreen } = await account(records, shelves(2, 2, 50));
    const draft = smallerCubes(onScreen, 40);
    const real = relayoutMoves(onScreen.placement, onScreen.config!.furniture, computeInitial(records, draft).byPosition, draft.furniture).length;
    expect(real).toBeGreaterThan(0);
    expect(real).toBeLessThan(records.length);
    // The save lands on the server, but its answer never comes back (a phone losing signal).
    const io = { load: loadFrom(db), save: async (target: Map<string, string>, event: RecomputeEvent) => (saveSetup(db, draft, target, event), never()) };
    const result = await recomputeRemote(io, onScreen, draft, 40);
    expect(result).not.toBeNull();
    expect(result!.plan.moves).toHaveLength(real);
    expect(result!.next.config!.furniture[0]!.key).toBe("save2-0");
    // Undo gets the map the user had.
    expect(result!.plan.before?.config).toBe(onScreen.config);
    expect(db.events.at(-1)).toMatchObject({ kind: "relayout", movedCount: real });
  });

  it("is a failure when the save never reached the server", async () => {
    const { db, onScreen } = await account(records, shelves(2, 2, 50));
    const draft = smallerCubes(onScreen, 40);
    const io = { load: loadFrom(db), save: async () => Promise.reject(new TypeError("Failed to fetch")) };
    expect(await recomputeRemote(io, onScreen, draft, 40)).toBeNull();
    expect(db.saves).toBe(1);
  });

  it("isn't mistaken for a save that landed when the shelves didn't change (Generate map pressed again)", async () => {
    const { db, onScreen } = await account(records, shelves(2, 2, 50));
    const same = structuredClone(onScreen.config!);
    const failed = { load: loadFrom(db), save: async () => Promise.reject(new TypeError("Failed to fetch")) };
    expect(await recomputeRemote(failed, onScreen, same, 40)).toBeNull();
    const landed = { load: loadFrom(db), save: async (target: Map<string, string>, event: RecomputeEvent) => (saveSetup(db, same, target, event), never()) };
    expect(await recomputeRemote(landed, onScreen, same, 40)).not.toBeNull();
  });

  it("trying again after one that landed unnoticed counts only the real changes, and Undo still has the map the user had", async () => {
    const { db, onScreen } = await account(records, shelves(2, 2, 50));
    const draft = smallerCubes(onScreen, 40);
    const target = computeInitial(records, draft).byPosition;
    const real = relayoutMoves(onScreen.placement, onScreen.config!.furniture, target, draft.furniture).length;
    // The first try lands, but neither its answer nor the check after it gets through.
    let offline = false;
    const first = {
      load: async () => (offline ? Promise.reject(new TypeError("Failed to fetch")) : loadFrom(db)()),
      save: async (t: Map<string, string>, event: RecomputeEvent) => {
        saveSetup(db, draft, t, event);
        offline = true;
        throw new TypeError("Failed to fetch");
      },
    };
    expect(await recomputeRemote(first, onScreen, draft, 40)).toBeNull();
    // Compared with the shelves reloaded now (new keys), every record would seem to move.
    const reloaded = await loadFrom(db)();
    expect(relayoutMoves(reloaded.placement, reloaded.config!.furniture, target, draft.furniture)).toHaveLength(records.length);
    // The map on screen didn't change, so the second try is counted against it.
    const second = { load: loadFrom(db), save: async (t: Map<string, string>, event: RecomputeEvent) => saveSetup(db, draft, t, event) };
    const result = await recomputeRemote(second, onScreen, draft, 40);
    expect(result!.plan.moves).toHaveLength(real);
    expect(result!.plan.before?.config.furniture[0]!.key).toBe("save1-0");
    expect(db.events.at(-1)?.movedCount).toBe(real);
  });

  it("gives each step its own time limit, so a slow but working connection isn't cut off by the steps before", async () => {
    const { db, onScreen } = await account(records, shelves(2, 2, 50));
    const draft = smallerCubes(onScreen, 40);
    // Load, save, and load again each take 120 ms: 360 ms in all, over a 200 ms limit for the whole save.
    const io = {
      load: async () => (await wait(120), loadFrom(db)()),
      save: async (t: Map<string, string>, event: RecomputeEvent) => (await wait(120), saveSetup(db, draft, t, event)),
    };
    const result = await recomputeRemote(io, onScreen, draft, 200);
    expect(result?.next.config?.furniture[0]?.defaultCapacity).toBe(40);
  });

  it("sends nothing when the records can't even be loaded first", async () => {
    const { db, onScreen } = await account(records, shelves(2, 2, 50));
    let saved = false;
    const io = { load: async () => Promise.reject(new TypeError("Failed to fetch")), save: async () => void (saved = true) };
    expect(await recomputeRemote(io, onScreen, smallerCubes(onScreen, 40), 40)).toBeNull();
    expect(saved).toBe(false);
    expect(db.saves).toBe(1);
  });
});

describe("saveLanded: are the shelves on the server the ones just sent?", () => {
  it("needs the same shelves, saved after the ones that were there", async () => {
    const { db, onScreen } = await account(lps(10), shelves(1, 1, 20));
    const keys = onScreen.config!.furniture.map((f) => f.key);
    expect(saveLanded(db.config, onScreen.config!, keys)).toBe(false);
    saveSetup(db, onScreen.config!, new Map(), { kind: "relayout", moves: [], movedCount: 0 });
    expect(saveLanded(db.config, onScreen.config!, keys)).toBe(true);
    expect(saveLanded(db.config, smallerCubes(onScreen, 5), keys)).toBe(false);
    // A first map: any shelves are new.
    expect(saveLanded(db.config, onScreen.config!, null)).toBe(true);
    expect(saveLanded(null, onScreen.config!, null)).toBe(false);
  });
});

describe("Generate map in the browser demo", () => {
  const records = lps(40);
  const config = shelves(2, 1, 30);
  const data = { records, config, placement: computeInitial(records, config).byPosition, fetchedAt: "x" };

  it("changes nothing when this browser couldn't save it, so Shelves & order keeps the edits", () => {
    const draft = { ...config, settings: { ...config.settings, sortLevels: ["year" as const] } };
    expect(recomputeLocal(data, draft, () => false)).toBeNull();
    expect(data.config).toBe(config);
  });

  it("gives the new map once it's saved, with what it moved and the map to go back to", () => {
    const draft = { ...config, settings: { ...config.settings, sortLevels: ["year" as const] } };
    const saved: Array<{ kind: string; movedCount: number }> = [];
    const result = recomputeLocal(data, draft, (_next, event) => (saved.push(event), true));
    expect(result?.next).toMatchObject({ config: draft, fetchedAt: "x" });
    expect(result?.plan.before?.config).toBe(config);
    expect(saved).toEqual([{ kind: "relayout", movedCount: result!.plan.moves.length }]);
  });
});

describe("Undo of a recompute", () => {
  it("puts back into the old layout the records a sync placed in the meantime, instead of leaving them off the map", async () => {
    const records = lps(300);
    const { db, onScreen } = await account(records, shelves(4, 4, 25));
    // Recompute by year, saved: new shelves, new ids.
    const byYear: ShelfConfig = { ...structuredClone(onScreen.config!), settings: { ...onScreen.config!.settings, sortLevels: ["year"] } };
    const plan = planRecompute(onScreen, records, byYear);
    saveSetup(db, byYear, plan.target, plan.event);
    const recomputed = await loadFrom(db)();
    // A sync brings five records and places them into the recomputed layout.
    const synced = [...records, ...["Aa", "Bb", "Mm", "Tt", "Zz"].map((artist, i) => lp(`new${i}`, artist, 1999))];
    const newIds = new Set(synced.slice(300).map((r) => r.id));
    const placedNow = placeNewRecords(synced, recomputed.config!, recomputed.placement, newIds).placement;
    expect([...newIds].every((id) => placedNow.has(id))).toBe(true);

    const undo = { ...plan.before!, moves: plan.moves };
    const restored = restoredPlacement(synced, placedNow, undo);
    expect(restored.placed).toBe(5);
    const oldCompartments = new Set(onScreen.config!.furniture.flatMap((f) => f.compartments.map((c) => c.id)));
    expect(synced.every((r) => oldCompartments.has(restored.placement.get(r.id)!))).toBe(true);
    // The log has the recompute's moves backwards, then the new records'.
    expect(undoMoves(undo, restored)).toHaveLength(plan.moves.length + restored.moves.length);
  });

  it("leaves off the map a record that was off it before the recompute", () => {
    const records = lps(8);
    const small = shelves(2, 1, 3);
    const before = computeInitial(records, small).byPosition;
    expect(before.size).toBe(6);
    const bigger = shelves(2, 1, 5);
    const plan = planRecompute({ config: small, placement: before }, records, bigger);
    expect(plan.target.size).toBe(8);
    const restored = restoredPlacement(records, plan.target, { ...plan.before!, moves: plan.moves });
    expect(restored).toEqual({ placement: before, moves: [], placed: 0 });
  });

  it("changes nothing in the browser demo when it couldn't be saved", () => {
    const records = lps(20);
    const config = shelves(2, 1, 15);
    const placement = computeInitial(records, config).byPosition;
    const data = { records, config, placement };
    const plan = planRecompute(data, records, shelves(2, 1, 12));
    expect(undoLocal({ ...data, config: shelves(2, 1, 12), placement: plan.target }, { ...plan.before!, moves: plan.moves }, () => false)).toBeNull();
    const result = undoLocal({ ...data, config: shelves(2, 1, 12), placement: plan.target }, { ...plan.before!, moves: plan.moves }, () => true);
    expect(result?.next.placement).toEqual(placement);
  });
});
