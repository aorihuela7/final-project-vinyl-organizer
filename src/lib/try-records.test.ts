import { describe, expect, it } from "vitest";
import { randomRecordId, tryArtists } from "./try-records";

const shelf = (artists: string[]) => artists.map((artist, i) => ({ id: `r${i}`, artist }));

describe("artists to try before searching", () => {
  it("offers the artists with the most records, each opening where the artist starts on the shelf", () => {
    const placed = shelf(["Abba", "Charly García", "Charly García", "Fito Páez", "Fito Páez", "Fito Páez", "Queen", "Soda Stereo", "Soda Stereo"]);
    expect(tryArtists(placed)).toEqual([
      { name: "Fito Páez", recordId: "r3", count: 3 },
      { name: "Charly García", recordId: "r1", count: 2 },
      { name: "Soda Stereo", recordId: "r7", count: 2 },
    ]);
    expect(tryArtists(placed, 1)).toEqual([{ name: "Fito Páez", recordId: "r3", count: 3 }]);
  });

  it("counts one artist however Discogs spells it, named the way most of its records are", () => {
    const placed = shelf(["The Beatles", "Beatles", "beatles", "Nirvana (2)", "Nirvana", "Abba"]);
    expect(tryArtists(placed, 2)).toEqual([
      { name: "The Beatles", recordId: "r0", count: 3 },
      { name: "Nirvana", recordId: "r3", count: 2 },
    ]);
    // Where the artist starts on the shelf, under the spelling most records use.
    expect(tryArtists(shelf(["Charly Garcia", "Charly García", "Charly García"]))).toEqual([{ name: "Charly García", recordId: "r0", count: 3 }]);
  });

  it("leaves out compilations, and offers nothing for an empty shelf", () => {
    expect(tryArtists(shelf(["Various", "Various", "Various", "Abba"]))).toEqual([{ name: "Abba", recordId: "r3", count: 1 }]);
    expect(tryArtists([])).toEqual([]);
  });
});

describe("a random record", () => {
  it("picks any record on the map, and none from an empty shelf", () => {
    const placed = shelf(["Abba", "Bjork", "Cerati"]);
    expect(randomRecordId(placed, () => 0)).toBe("r0");
    expect(randomRecordId(placed, () => 0.5)).toBe("r1");
    expect(randomRecordId(placed, () => 0.9999)).toBe("r2");
    expect(randomRecordId([], () => 0.5)).toBeNull();
  });
});
