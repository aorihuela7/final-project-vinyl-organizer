/**
 * "You already have this record": before adding one, a copy already in the
 * collection, either the same Discogs release or another edition of it.
 */
import type { RecordInput } from "@/lib/discogs/map";
import { artistIdentity } from "@/lib/layout";
import { normalizeTitle } from "@/lib/layout/normalize";
import { collator } from "@/lib/layout/sort";
import { groupOf, type StoredRecord } from "./model";

export type OwnedCopy = {
  record: StoredRecord;
  /** The very same Discogs release; false for another edition (same artist and title, same format group). */
  sameRelease: boolean;
};

/**
 * The copy of `candidate` the collection already has, if any. Another edition
 * counts when the artist and the title match the way the shelf compares names
 * (case, accents, a Discogs "(2)" and a leading article don't count) and it
 * goes on the same kind of shelf: an LP isn't a copy of the CD.
 */
export function findOwnedCopy(
  records: readonly StoredRecord[],
  candidate: Pick<RecordInput, "discogs_release_id" | "artist" | "title" | "format_group">,
): OwnedCopy | null {
  const same = records.find((r) => r.discogs_release_id === candidate.discogs_release_id);
  if (same) return { record: same, sameRelease: true };
  if (candidate.format_group === "other") return null;
  const artist = artistIdentity(candidate.artist);
  const title = normalizeTitle(candidate.title, false);
  const edition = records.find(
    (r) => groupOf(r) === candidate.format_group && artistIdentity(r.artist) === artist && collator.compare(normalizeTitle(r.title, false), title) === 0,
  );
  return edition ? { record: edition, sameRelease: false } : null;
}
