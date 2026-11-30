/** Instant search over the collection, ignoring accents and case. */
import { displayArtist } from "@/lib/layout";

export function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

type Searchable = { id: string; artist: string; title: string; label?: string | null; year?: number | null };

/** How many results the collection search lists; the rest are counted, and narrowing the query finds them. */
export const SEARCH_LIMIT = 50;

export type SearchResult<T> = {
  /** The best matches, at most `limit`. */
  results: T[];
  /** How many records matched in all. */
  total: number;
};

/** A record's artist and title folded, and everything a query can match, folded. */
type Folded = { artist: string; title: string; haystack: string };
const foldedCache = new WeakMap<readonly Searchable[], Folded[]>();

/**
 * Every record folded, once per records array rather than at every keystroke
 * (the collection is React state: a change makes a new array, never edits one).
 */
function foldedOf(records: readonly Searchable[]): Folded[] {
  let folded = foldedCache.get(records);
  if (!folded || folded.length !== records.length) {
    folded = records.map((r) => {
      const artist = fold(displayArtist(r.artist));
      const title = fold(r.title);
      return { artist, title, haystack: `${artist} ${title} ${fold(r.label ?? "")} ${r.year ?? ""}` };
    });
    foldedCache.set(records, folded);
  }
  return folded;
}

/**
 * Every word of the query must appear in artist, title, label, or year.
 * Artist/title prefix matches rank first. Equal scores follow `rank` (lower
 * first: where the record stands on the shelf, see shelfRank), so an artist's
 * records read left to right like the shelf; then artist and title.
 */
export function searchRecords<T extends Searchable>(
  records: readonly T[],
  query: string,
  { limit = SEARCH_LIMIT, rank }: { limit?: number; rank?: (id: string) => number } = {},
): SearchResult<T> {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { results: [], total: 0 };
  const scored: Array<{ r: T; score: number; at: number }> = [];
  const folded = foldedOf(records);
  for (let i = 0; i < records.length; i++) {
    const r = records[i]!;
    const { artist, title, haystack } = folded[i]!;
    if (!words.every((w) => haystack.includes(w))) continue;
    let score = 0;
    for (const w of words) {
      if (artist.startsWith(w) || title.startsWith(w)) score += 3;
      else if (artist.includes(` ${w}`) || title.includes(` ${w}`)) score += 2;
      else score += 1;
    }
    scored.push({ r, score, at: rank ? rank(r.id) : Infinity });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      // Infinity (off the map) never subtracts: compare instead.
      (a.at === b.at ? 0 : a.at < b.at ? -1 : 1) ||
      displayArtist(a.r.artist).localeCompare(displayArtist(b.r.artist)) ||
      a.r.title.localeCompare(b.r.title),
  );
  return { results: scored.slice(0, limit).map((s) => s.r), total: scored.length };
}

/**
 * Where each record stands on the map, as one number for ordering: the
 * format groups in the order given (the map's), then each record's place in
 * its group. Records off the map get Infinity, so they come last.
 */
export function shelfRank(groups: ReadonlyArray<ReadonlyMap<string, number>>): (id: string) => number {
  const offsets: number[] = [];
  let offset = 0;
  for (const positions of groups) {
    offsets.push(offset);
    offset += positions.size;
  }
  return (id) => {
    for (let i = 0; i < groups.length; i++) {
      const at = groups[i]!.get(id);
      if (at !== undefined) return offsets[i]! + at;
    }
    return Infinity;
  };
}
