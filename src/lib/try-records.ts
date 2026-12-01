/**
 * Something to try before searching (the empty record card, and under the
 * search on phones): the artists with the most records on the map, each
 * opening its first record in shelf order (where the artist starts), and a
 * record picked at random. A visitor to a stranger's shelf (the demo) then
 * doesn't have to guess names until one matches.
 */
import { artistIdentity, displayArtist } from "@/lib/layout";

export type TryArtist = { name: string; recordId: string; count: number };

/** Compilations ("Various") aren't an artist to try. */
const NOT_AN_ARTIST = new Set(["various", "various artists"]);

/**
 * The `n` artists with the most records among `placed` (the records on the
 * map, in shelf order), the same artist however it's spelled ("The Beatles",
 * "Beatles", "Charly Garcia"): most records first, then whoever comes first on
 * the shelf. Each is named the way most of its records spell it.
 */
export function tryArtists(placed: ReadonlyArray<{ id: string; artist: string }>, n = 3): TryArtist[] {
  const byArtist = new Map<string, { recordId: string; count: number; first: number; spellings: Map<string, number> }>();
  placed.forEach((r, i) => {
    const key = artistIdentity(r.artist);
    if (!key || NOT_AN_ARTIST.has(key)) return;
    const name = displayArtist(r.artist);
    const seen = byArtist.get(key);
    if (!seen) return void byArtist.set(key, { recordId: r.id, count: 1, first: i, spellings: new Map([[name, 1]]) });
    seen.count++;
    seen.spellings.set(name, (seen.spellings.get(name) ?? 0) + 1);
  });
  return [...byArtist.values()]
    .sort((a, b) => b.count - a.count || a.first - b.first)
    .slice(0, n)
    .map(({ recordId, count, spellings }) => {
      // The most common spelling; on a tie, the one met first on the shelf (Maps keep that order).
      let name = "";
      let most = 0;
      for (const [spelling, times] of spellings) if (times > most) [name, most] = [spelling, times];
      return { name, recordId, count };
    });
}

/** Any record of `placed`, or null when there's none. */
export function randomRecordId(placed: ReadonlyArray<{ id: string }>, random: () => number = Math.random): string | null {
  if (placed.length === 0) return null;
  return placed[Math.min(placed.length - 1, Math.floor(random() * placed.length))]!.id;
}
