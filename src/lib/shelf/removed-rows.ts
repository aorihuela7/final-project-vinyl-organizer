/**
 * Shelves removed in Shelves & order stay on screen, with Undo, where their
 * card was, until the edits are saved or discarded. `at` is the removed
 * shelf's row among all the rows on screen (shelves and removed ones): the
 * list keeps its length when a shelf is removed or put back, so every `at`
 * stays right as long as the removed rows go in from the top.
 */
import { uniqueShelfName, type FurnitureConfig, type ShelfConfig } from "./model";

/** A shelf removed from the unsaved edits, shown with "Undo" where its card was (`at`, among the rows on screen). */
export type RemovedShelf = { shelf: FurnitureConfig; at: number };

/** The rows of Shelves & order: a shelf (`index`: its place in the flow), or a removed one. */
export type SetupRow = { kind: "shelf"; shelf: FurnitureConfig; index: number } | { kind: "removed"; entry: RemovedShelf };

/** What removing and putting back shelves changes in the unsaved edits. */
export type EditsWithRemoved = { config: ShelfConfig; removed: RemovedShelf[] };

const inFlowOrder = (list: readonly FurnitureConfig[]) => [...list].sort((a, b) => a.sortIndex - b.sortIndex);
const reindex = (list: FurnitureConfig[]) => list.map((f, i) => ({ ...f, sortIndex: i }));

/**
 * The shelves in flow order, with each removed one back at its own row.
 * Removed rows go in from the top (by `at`, not in the order they were
 * removed): one removed later but above another must be in place first.
 */
export function setupRows(furniture: readonly FurnitureConfig[], removed: readonly RemovedShelf[]): SetupRow[] {
  const rows: SetupRow[] = inFlowOrder(furniture).map((shelf, index) => ({ kind: "shelf", shelf, index }));
  for (const entry of [...removed].sort((a, b) => a.at - b.at)) rows.splice(Math.min(entry.at, rows.length), 0, { kind: "removed", entry });
  return rows;
}

/** Removes a shelf from the edits; its row stays, with Undo. */
export function removeShelf<E extends EditsWithRemoved>(edits: E, key: string): E {
  const shelf = edits.config.furniture.find((f) => f.key === key);
  if (!shelf) return edits;
  const at = setupRows(edits.config.furniture, edits.removed).findIndex((r) => r.kind === "shelf" && r.shelf.key === key);
  return {
    ...edits,
    config: { ...edits.config, furniture: reindex(inFlowOrder(edits.config.furniture).filter((f) => f.key !== key)) },
    removed: [...edits.removed, { shelf, at }],
  };
}

/** Puts a removed shelf back where its row is: after the shelves shown above it, with a name no other shelf has. */
export function restoreShelf<E extends EditsWithRemoved>(edits: E, key: string): E {
  const rows = setupRows(edits.config.furniture, edits.removed);
  const row = rows.findIndex((r) => r.kind === "removed" && r.entry.shelf.key === key);
  if (row < 0) return edits;
  const { shelf } = (rows[row] as Extract<SetupRow, { kind: "removed" }>).entry;
  const above = rows.slice(0, row).filter((r) => r.kind === "shelf").length;
  const list = inFlowOrder(edits.config.furniture);
  list.splice(above, 0, { ...shelf, name: uniqueShelfName(shelf.name, list.map((f) => f.name)) });
  return { ...edits, config: { ...edits.config, furniture: reindex(list) }, removed: edits.removed.filter((x) => x.shelf.key !== key) };
}
