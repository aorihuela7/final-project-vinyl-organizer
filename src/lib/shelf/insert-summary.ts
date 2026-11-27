/**
 * What adding a record does to the shelf, in words: whether the new record
 * gets a place, how many moves that takes, and which records it pushes off
 * the shelves. "Add a new record" and the notice after adding say the same thing.
 */
import { msg, type Msg } from "@/i18n/core";

export type InsertSummary = {
  /** The new record has a compartment (false: the shelves had no room for it). */
  placed: boolean;
  /** Moves to make on the real shelf, putting the new record in included. */
  movedCount: number;
  /** Other records that no longer fit (they're off the shelves now), never the new one. */
  pushedOff: string[];
};

/** Reads an insertion's result for the record that was added. */
export function summarizeInsert(result: { target: string | null; movedCount: number; overflow: readonly string[] }, recordId: string): InsertSummary {
  return { placed: result.target !== null, movedCount: result.movedCount, pushedOff: result.overflow.filter((id) => id !== recordId) };
}

/** The notice after adding a record: no room for it, a record it pushed off the shelves, or the moves it takes. */
export function addedNotice(summary: InsertSummary, titleOf: (id: string) => string): Msg {
  if (!summary.placed) return msg("notices.addedOffShelf");
  if (summary.pushedOff.length > 0) return msg("notices.addedPushedOff", { count: summary.pushedOff.length, title: titleOf(summary.pushedOff[0]!) });
  return summary.movedCount <= 1 ? msg("notices.addedOneMove") : msg("notices.addedMoves", { count: summary.movedCount });
}
