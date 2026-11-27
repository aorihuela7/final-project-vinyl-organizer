/**
 * Generate map and its Undo, outside React: what a recompute changes, saving
 * the shelves without being fooled by a slow connection, and the map an Undo
 * puts back. The browser demo and the signed-in app both go through here.
 */
import type { Move, Placement } from "@/lib/layout";
import { withTimeout } from "@/lib/timeout";
import { computeInitial, relayoutMoves, sameShelfConfig, type ShelfConfig, type StoredRecord } from "./model";
import { placeNewRecords } from "./place-new";

/** A map: the collection, its shelves, and where each record is (record → compartment). */
export type MapState = { records: StoredRecord[]; config: ShelfConfig | null; placement: Placement };

/** The map before a recompute: what its Undo puts back. */
export type MapBefore = { config: ShelfConfig; placement: Placement };

/** A recompute's Undo: the map before it, and the moves it made. */
export type MapUndo = MapBefore & { moves: Move[] };

/** What a recompute writes to the layout log. */
export type RecomputeEvent = { kind: "initial" | "relayout"; moves: Move[]; movedCount: number };

export type RecomputePlan = {
  /** The new layout: record → position key (sortIndex:row:col), so it can be saved before compartments have ids. */
  target: Map<string, string>;
  /** The map it replaces, with only the records still in the collection; null for a first map. */
  before: MapBefore | null;
  /** The records that really change compartment (by shelf, row, and column). */
  moves: Move[];
  event: RecomputeEvent;
};

/**
 * What Generate map does to `records` with the shelves of `config` (the
 * draft), compared with `onScreen`: the map the preview counted, whose shelf
 * keys the draft carries. Never with shelves reloaded from the server: a save
 * that landed unnoticed gives every shelf a new key, so every record would
 * seem to move, and Undo would bring back that save instead of the map the user had.
 */
export function planRecompute(onScreen: Pick<MapState, "config" | "placement"> | null, records: readonly StoredRecord[], config: ShelfConfig): RecomputePlan {
  const { byPosition: target } = computeInitial(records, config);
  const ids = new Set(records.map((r) => r.id));
  const before =
    onScreen?.config && onScreen.placement.size > 0 ? { config: onScreen.config, placement: new Map([...onScreen.placement].filter(([id]) => ids.has(id))) } : null;
  const moves = before ? relayoutMoves(before.placement, before.config.furniture, target, config.furniture) : [];
  return { target, before, moves, event: { kind: before ? "relayout" : "initial", moves, movedCount: before ? moves.length : target.size } };
}

/**
 * Whether the shelves on the server are the ones just sent, saved after the
 * shelves whose keys were `keysBefore` (null: there were none). Every save
 * gives each shelf a new key, which tells a save that landed apart from one
 * that didn't even when the shelves themselves didn't change (Generate map
 * pressed again, or the Undo of a recompute that only laid the map out again).
 */
export function saveLanded(server: ShelfConfig | null, sent: ShelfConfig, keysBefore: readonly string[] | null): boolean {
  if (!server || !sameShelfConfig(server, sent)) return false;
  const before = new Set(keysBefore ?? []);
  return server.furniture.every((f) => !before.has(f.key));
}

/** Saving the shelves and loading them back: the signed-in app's database. */
export type ShelfStore<D> = {
  /** Saves; `signal` gives up waiting (the server may still finish the save). */
  save: (signal: AbortSignal) => Promise<void>;
  load: () => Promise<D>;
};

export type SaveResult<D> = { saved: true; next: D } | { saved: false };

/**
 * Saves shelves and loads them back, each step with its own time limit. A
 * save can land even when its answer never arrives (a phone losing signal, a
 * slow save given up on): then the shelves are loaded once more, and if
 * they're the ones just sent, saved since `keysBefore`, it's a success. Not
 * saved, or not known, is a failure; trying again is safe, since a recompute
 * is counted against the map on screen (planRecompute).
 */
export async function saveShelves<D extends { config: ShelfConfig | null }>(
  store: ShelfStore<D>,
  sent: ShelfConfig,
  keysBefore: readonly string[] | null,
  timeoutMs: number,
): Promise<SaveResult<D>> {
  try {
    await withTimeout(timeoutMs, store.save);
    return { saved: true, next: await withTimeout(timeoutMs, () => store.load()) };
  } catch {
    const check = await withTimeout(timeoutMs, () => store.load()).catch(() => null);
    return check && saveLanded(check.config, sent, keysBefore) ? { saved: true, next: check } : { saved: false };
  }
}

/** The keys of a map's shelves, as saveLanded compares them (null: no shelves). */
export const shelfKeys = (config: ShelfConfig | null): string[] | null => config?.furniture.map((f) => f.key) ?? null;

/**
 * Generate map, signed in: the records as they are now (a background sync may
 * have added or removed some), the new layout counted against the map on
 * screen, and the shelves saved (saveShelves). Null when it wasn't saved, or
 * can't be known to be: nothing on screen changes, and the user can try again.
 */
export async function recomputeRemote<D extends MapState>(
  io: { load: () => Promise<D>; save: (target: Map<string, string>, event: RecomputeEvent, signal: AbortSignal) => Promise<void> },
  onScreen: Pick<MapState, "config" | "placement"> | null,
  config: ShelfConfig,
  timeoutMs: number,
): Promise<{ next: D; plan: RecomputePlan } | null> {
  let current: D;
  try {
    // Nothing is sent if this fails.
    current = await withTimeout(timeoutMs, () => io.load());
  } catch {
    return null;
  }
  const plan = planRecompute(onScreen, current.records, config);
  const result = await saveShelves({ save: (signal) => io.save(plan.target, plan.event, signal), load: io.load }, config, shelfKeys(current.config), timeoutMs);
  return result.saved ? { next: result.next, plan } : null;
}

/** What the browser demo writes to its own log. */
export type LocalEvent = { kind: string; movedCount: number };

/**
 * Generate map in the browser demo: the new map, once this browser has saved
 * it. Null when it couldn't (storage full or blocked): nothing changes, and
 * Shelves & order keeps the edits.
 */
export function recomputeLocal<D extends MapState>(data: D, config: ShelfConfig, save: (next: D, event: LocalEvent) => boolean): { next: D; plan: RecomputePlan } | null {
  const plan = planRecompute(data, data.records, config);
  const next = { ...data, config, placement: plan.target } as D;
  return save(next, { kind: plan.event.kind, movedCount: plan.event.movedCount }) ? { next, plan } : null;
}

export type RestoredMap = {
  placement: Placement;
  /** Moves for the records placed since the recompute, put back into the restored layout. */
  moves: Move[];
  /** How many of them found a place. */
  placed: number;
};

/**
 * The placement an Undo restores: every record still in the collection where
 * it was before the recompute. Records placed since (new ones a sync brought;
 * not ones the recompute itself placed, which were off the map before it) go
 * back in through insertion into the restored layout, instead of falling off the map.
 */
export function restoredPlacement(records: StoredRecord[], now: Placement, undo: MapUndo): RestoredMap {
  const ids = new Set(records.map((r) => r.id));
  const kept: Placement = new Map([...undo.placement].filter(([id]) => ids.has(id)));
  const placedByRecompute = new Set(undo.moves.filter((m) => m.from === null).map((m) => m.recordId));
  const since = new Set(records.filter((r) => now.has(r.id) && !undo.placement.has(r.id) && !placedByRecompute.has(r.id)).map((r) => r.id));
  if (since.size === 0) return { placement: kept, moves: [], placed: 0 };
  const result = placeNewRecords(records, undo.config, kept, since);
  return { placement: result.placement, moves: result.moves, placed: result.placed };
}

/** The moves an Undo writes to the layout log: the recompute's, backwards, then those of the records placed since. */
export function undoMoves(undo: MapUndo, restored: RestoredMap): Move[] {
  return [...undo.moves.map((m) => ({ recordId: m.recordId, from: m.to, to: m.from })), ...restored.moves];
}

/**
 * The Undo of a recompute in the browser demo: the map before it, once this
 * browser has saved it. Null when it couldn't: nothing changes, and the Undo stays.
 */
export function undoLocal<D extends MapState>(data: D, undo: MapUndo, save: (next: D, event: LocalEvent) => boolean): { next: D; restored: RestoredMap; moves: Move[] } | null {
  const restored = restoredPlacement(data.records, data.placement, undo);
  const moves = undoMoves(undo, restored);
  const next = { ...data, config: undo.config, placement: restored.placement } as D;
  return save(next, { kind: "relayout", movedCount: moves.length }) ? { next, restored, moves } : null;
}
