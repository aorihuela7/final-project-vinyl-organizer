import { describe, expect, it } from "vitest";
import { insertRecord, traverse, type Placement } from "@/lib/layout";
import { numbered, rec, shelf } from "@/lib/layout/test-helpers";
import { undoAddMoves } from "./undo-add";

/** Undo as "Add a new record" and its notice do it: the new record out, then the moves back. */
function undo(after: Placement, recordId: string, moves: Parameters<typeof undoAddMoves>[2], inCollection: Set<string>) {
  const placement = new Map(after);
  placement.delete(recordId);
  const back = undoAddMoves(placement, recordId, moves, inCollection);
  for (const m of back) placement.set(m.recordId, m.to!);
  return { placement, back };
}

describe("Undo right after adding a record", () => {
  const settings = { levels: ["artist" as const], ignoreArticles: false };

  it("puts back the record that adding it anyway pushed off a full shelf", () => {
    // One row of two compartments of 3, full: A-0…A-2 in the first, A-3…A-5 in the second.
    const slots = traverse([shelf({ rows: 1, cols: 2, defaultCapacity: 3 })], "lp");
    const records = numbered(6);
    const placement: Placement = new Map(records.map((r, i) => [r.id, slots[i < 3 ? 0 : 1]!.id]));
    const added = rec("A0002x", { id: "new" });
    const result = insertRecord({ slots, records, placement, settings }, added, "minimum");
    // It goes in the second compartment, and the last record falls off the shelves.
    expect(result.overflow).toEqual(["A-5"]);
    expect(result.moves).toContainEqual({ recordId: "A-5", from: slots[1]!.id, to: null });

    const { placement: back } = undo(result.placement, "new", result.moves, new Set(records.map((r) => r.id)));
    expect(back).toEqual(placement);
  });

  it("puts back what a cascade pushed along, and the one it pushed off", () => {
    const slots = traverse([shelf({ rows: 1, cols: 3, defaultCapacity: 2 })], "lp");
    const records = numbered(6);
    const placement: Placement = new Map(records.map((r, i) => [r.id, slots[Math.floor(i / 2)]!.id]));
    const result = insertRecord({ slots, records, placement, settings }, rec("A0000x", { id: "new" }), "naive");
    expect(result.overflow).toEqual(["A-5"]);
    expect(undo(result.placement, "new", result.moves, new Set(records.map((r) => r.id))).placement).toEqual(placement);
  });

  it("leaves alone a record that moved since, or that left the collection", () => {
    const slots = traverse([shelf({ rows: 1, cols: 2, defaultCapacity: 3 })], "lp");
    const records = numbered(6);
    const placement: Placement = new Map(records.map((r, i) => [r.id, slots[i < 3 ? 0 : 1]!.id]));
    const result = insertRecord({ slots, records, placement, settings }, rec("A0002x", { id: "new" }), "minimum");
    // A-5 was put somewhere since (a new map placed it again): it stays there.
    const since = new Map(result.placement).set("A-5", slots[0]!.id);
    expect(undo(since, "new", result.moves, new Set(records.map((r) => r.id))).back).toEqual([]);
    // A-5 is gone from the collection (a sync removed it): nothing to put back.
    const gone = new Set(records.map((r) => r.id).filter((id) => id !== "A-5"));
    expect(undo(result.placement, "new", result.moves, gone).back).toEqual([]);
  });
});
