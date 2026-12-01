import { describe, expect, it } from "vitest";
import type { RecordInput } from "@/lib/discogs/map";
import { findOwnedCopy } from "./owned-copy";
import type { StoredRecord } from "./model";

function record(id: string, releaseId: number, artist: string, title: string, format: Partial<StoredRecord> = {}): StoredRecord {
  return {
    id,
    origin: "import",
    discogs_release_id: releaseId,
    discogs_instance_id: null,
    artist,
    title,
    year: null,
    label: null,
    genre: "Jazz",
    styles: [],
    format_name: "Vinyl",
    format_qty: 1,
    format_descriptions: ["LP", "Album"],
    media: "vinyl",
    size_inches: 12,
    format_group: "lp",
    cover_url: null,
    thumb_url: null,
    discogs_url: `https://www.discogs.com/release/${releaseId}`,
    date_added: null,
    ...format,
  };
}

const candidate = (releaseId: number, artist: string, title: string, format_group: RecordInput["format_group"] = "lp") => ({ discogs_release_id: releaseId, artist, title, format_group });

const shelf = [
  record("a", 2772432, "Miles Davis", "Kind Of Blue"),
  record("b", 10, "The Beatles", "Abbey Road"),
  record("c", 20, "Soda Stereo (2)", "Canción Animal"),
  record("d", 30, "Nirvana", "Nevermind", { format_name: "CD", media: "cd", size_inches: null, format_group: "cd", format_descriptions: ["Album"] }),
];

describe("a copy already in the collection", () => {
  it("finds the same release", () => {
    expect(findOwnedCopy(shelf, candidate(2772432, "Miles Davis", "Kind Of Blue"))).toEqual({ record: shelf[0], sameRelease: true });
  });

  it("finds another edition: same artist and title, whatever the case, accents, article, or Discogs suffix", () => {
    expect(findOwnedCopy(shelf, candidate(999, "Miles Davis", "Kind of Blue"))).toMatchObject({ record: { id: "a" }, sameRelease: false });
    expect(findOwnedCopy(shelf, candidate(998, "Beatles", "abbey road"))).toMatchObject({ record: { id: "b" }, sameRelease: false });
    expect(findOwnedCopy(shelf, candidate(997, "Soda Stereo", "Cancion Animal"))).toMatchObject({ record: { id: "c" }, sameRelease: false });
  });

  it("doesn't count another format as a copy, or another album", () => {
    expect(findOwnedCopy(shelf, candidate(996, "Miles Davis", "Kind Of Blue", "cd"))).toBeNull();
    expect(findOwnedCopy(shelf, candidate(995, "Nirvana", "Nevermind", "lp"))).toBeNull();
    expect(findOwnedCopy(shelf, candidate(994, "Miles Davis", "Sketches Of Spain"))).toBeNull();
    expect(findOwnedCopy(shelf, candidate(993, "Miles Davis Quintet", "Kind Of Blue"))).toBeNull();
  });
});
