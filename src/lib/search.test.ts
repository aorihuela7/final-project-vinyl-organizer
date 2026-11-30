import { describe, expect, it } from "vitest";
import { SEARCH_LIMIT, searchRecords, shelfRank } from "./search";

const records = [
  { id: "1", artist: "Miles Davis", title: "Kind of Blue", year: 1959 },
  { id: "2", artist: "Björk", title: "Homogenic", year: 1997 },
  { id: "3", artist: "Los Fabulosos Cadillacs", title: "El León", year: 1992 },
  { id: "4", artist: "Nirvana (2)", title: "Nevermind", year: 1991 },
];

const ids = (r: { results: Array<{ id: string }> }) => r.results.map((x) => x.id);

describe("searchRecords", () => {
  it("folds each record once per collection, not at every keystroke, and follows a new collection", () => {
    let reads = 0;
    // The label is only read to fold it, so its reads count the folds.
    const counted = records.map((r) => ({
      ...r,
      get label() {
        reads++;
        return "Columbia";
      },
    }));
    for (const query of ["ki", "kin", "kind", "kind of"]) expect(ids(searchRecords(counted, query))).toEqual(["1"]);
    expect(reads).toBe(records.length);
    // A change is a new array: searched as it is now.
    const renamed = counted.map((r) => (r.id === "1" ? { ...r, artist: "Davis Miles", title: "Blue" } : r));
    expect(ids(searchRecords(renamed, "kind"))).toEqual([]);
    expect(ids(searchRecords(renamed, "davis"))).toEqual(["1"]);
  });

  it("ignores accents and case", () => {
    expect(ids(searchRecords(records, "bjork"))).toEqual(["2"]);
    expect(ids(searchRecords(records, "LEON"))).toEqual(["3"]);
  });

  it("matches every word across artist and title", () => {
    expect(ids(searchRecords(records, "kind miles"))).toEqual(["1"]);
    expect(searchRecords(records, "kind nevermind")).toEqual({ results: [], total: 0 });
  });

  it("doesn't match the Discogs suffix and returns nothing for an empty query", () => {
    expect(searchRecords(records, "(2)")).toEqual({ results: [], total: 0 });
    expect(searchRecords(records, "  ")).toEqual({ results: [], total: 0 });
  });

  it("puts artist and title prefixes before matches inside a word", () => {
    const list = [
      { id: "a", artist: "Bonfito", title: "Uno" },
      { id: "b", artist: "Fito Páez", title: "Del 63" },
    ];
    expect(ids(searchRecords(list, "fito"))).toEqual(["b", "a"]);
  });

  it("lists equal matches in shelf order, records off the map last", () => {
    // Fito Páez's records as they came from Discogs (date added), and where each one stands.
    const fito = ["Del 63", "Giros", "Ey!", "Tercer Mundo", "Circo Beat"].map((title, i) => ({ id: `f${i}`, artist: "Fito Páez", title }));
    const shelf = new Map([
      ["f1", 40],
      ["f2", 12],
      ["f0", 11],
      ["f4", 41],
    ]);
    // f3 is off the map.
    expect(ids(searchRecords(fito, "fito", { rank: shelfRank([shelf]) }))).toEqual(["f0", "f2", "f1", "f4", "f3"]);
  });

  it("without a shelf to follow, orders equal matches by artist, then title", () => {
    const list = [
      { id: "1", artist: "Fito Páez", title: "Giros" },
      { id: "2", artist: "Fito Páez", title: "Del 63" },
      { id: "3", artist: "Fito Cabrales", title: "Antes de que cuente diez" },
    ];
    expect(ids(searchRecords(list, "fito"))).toEqual(["3", "2", "1"]);
  });

  it("lists at most the limit, and counts every match", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ id: `r${i}`, artist: "Various", title: `Compilation ${i}` }));
    const found = searchRecords(many, "various");
    expect(found.results).toHaveLength(SEARCH_LIMIT);
    expect(found.total).toBe(120);
    expect(searchRecords(many, "various", { limit: 12 }).results).toHaveLength(12);
    // "11" is in 11 and in 110 to 119.
    expect(searchRecords(many, "compilation 11").total).toBe(11);
  });
});

describe("shelfRank", () => {
  it("follows the format groups in order, then each record's place in its group", () => {
    const lps = new Map([
      ["lp0", 0],
      ["lp1", 1],
    ]);
    const cds = new Map([["cd0", 0]]);
    const rank = shelfRank([cds, lps]);
    expect(rank("cd0")).toBe(0);
    expect(rank("lp0")).toBe(1);
    expect(rank("lp1")).toBe(2);
    expect(rank("nowhere")).toBe(Infinity);
  });
});
