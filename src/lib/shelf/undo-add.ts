/**
 * Undo right after adding a record: the records its insertion moved go back
 * to where they were. Only those still where it left them (nothing moved
 * them since), and only those still in the collection.
 */
import type { Move, Placement } from "@/lib/layout";

/**
 * The moves that undo an insertion, for a placement the added record was
 * already taken out of. A record it pushed off the shelves (`to` null) comes
 * back too, if it's still off them: removing the new record made room for it.
 */
export function undoAddMoves(placement: Placement, recordId: string, moves: readonly Move[], inCollection: ReadonlySet<string>): Move[] {
  return moves
    .filter(
      (m) =>
        m.recordId !== recordId &&
        m.from !== null &&
        inCollection.has(m.recordId) &&
        (m.to === null ? !placement.has(m.recordId) : placement.get(m.recordId) === m.to),
    )
    .map((m) => ({ recordId: m.recordId, from: m.to, to: m.from }));
}
