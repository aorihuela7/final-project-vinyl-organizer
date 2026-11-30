/**
 * "Data provided by Discogs" goes next to every piece of Discogs data,
 * linking to that release's page. A spot that names one release links to
 * it; one that names several (a list of moves) links to Discogs itself, as
 * the search results and the compartment view do.
 */
import type { Move } from "@/lib/layout";
import { releaseUrl } from "./map";

export const DISCOGS_HOME = "https://www.discogs.com";

/** Where the attribution links for a spot that names these releases (unknown ones are left out). */
export function attributionHref(releaseIds: ReadonlyArray<number | null | undefined>): string {
  const ids = new Set(releaseIds.filter((id): id is number => typeof id === "number"));
  return ids.size === 1 ? releaseUrl([...ids][0]!) : DISCOGS_HOME;
}

/**
 * The releases a notice names on screen: the record its message names by
 * title (`releaseId`), and the records its moves name. A single move is said
 * right away; a list only once it's open (at most 50 lines, as MoveList shows).
 * Empty: nothing from Discogs is in view, so no attribution.
 */
export function noticeReleases(
  notice: { releaseId?: number; moves?: readonly Move[] },
  releaseOf: (recordId: string) => number | undefined,
  listOpen: boolean,
): number[] {
  const moves = notice.moves ?? [];
  const shown = moves.length === 1 || listOpen ? moves.slice(0, 50) : [];
  return [notice.releaseId, ...shown.map((m) => releaseOf(m.recordId))].filter((id): id is number => id !== undefined);
}
