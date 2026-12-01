import { describe, expect, it } from "vitest";
import { buildIndex, traverse, type LayoutRecord, type Placement, type SortSettings } from "@/lib/layout";
import { rec, shelf } from "@/lib/layout/test-helpers";
import { firstLetter, letterRange, plateLabels, plateLines, plateText, tightRange, twoLetters, yearRange, type Plate } from "./plates";

/** Lays out compartments exactly as given (each inner array is one compartment, in order) and returns their plates as text. */
function plates(compartments: LayoutRecord[][], settings: SortSettings): string[][] {
  const s = shelf({ rows: 1, cols: compartments.length, defaultCapacity: 100 });
  const slots = traverse([s], "lp");
  const placement: Placement = new Map();
  compartments.forEach((records, i) => records.forEach((r) => placement.set(r.id, slots[i]!.id)));
  const records = compartments.flat();
  const index = buildIndex(records, placement, slots, settings);
  const labels = plateLabels(index, settings);
  return slots.map((slot) => {
    const p = labels.get(slot.id);
    return p ? plateText(p, (g) => g, (n) => `${n} genres`) : [];
  });
}

function fullOf(compartments: LayoutRecord[][], settings: SortSettings): Array<Plate | undefined> {
  const s = shelf({ rows: 1, cols: compartments.length, defaultCapacity: 100 });
  const slots = traverse([s], "lp");
  const placement: Placement = new Map();
  compartments.forEach((records, i) => records.forEach((r) => placement.set(r.id, slots[i]!.id)));
  const index = buildIndex(compartments.flat(), placement, slots, settings);
  const labels = plateLabels(index, settings);
  return slots.map((s2) => labels.get(s2.id));
}

const byArtist: SortSettings = { levels: ["artist"], ignoreArticles: false };
const artists = (...names: string[]) => names.map((n) => rec(n));

describe("letters", () => {
  it("folds accents and case, and puts digits under #", () => {
    expect(firstLetter("Álvaro")).toBe("A");
    expect(firstLetter("5 Seconds of Summer")).toBe("#");
    expect(firstLetter("¡Ay! Mamá")).toBe("A");
    expect(twoLetters("almendra")).toBe("Al");
    expect(twoLetters("ÓSCAR")).toBe("Os");
    expect(twoLetters("50 Cent")).toBe("#");
  });

  it("uses the second letter only across a shared first letter", () => {
    expect(letterRange("Almendra", "Barbra Streisand", "Almendra", "Barbra Streisand")).toBe("Al – Ba");
    expect(letterRange("Charly García", "Daniel Santos", "Boney M.", "Eddie")).toBe("C – D");
    expect(letterRange("Sanz", "Sirope", "Rosalía", "Tame Impala")).toBe("S");
    expect(letterRange("Sabina", "Sting", "Sade", "Supertramp")).toBe("Sa – St");
  });

  it("never reads backwards: under one letter, the end shows at least as many letters as the start", () => {
    // The next compartment starts with T, so the end alone would be "S".
    expect(letterRange("Sabina", "Sting", "Sade", "Tame Impala")).toBe("Sa – St");
    // One letter at the start and two at the end still reads forwards.
    expect(letterRange("Sabina", "Sting", "Rosalía", "Supertramp")).toBe("S – St");
    // Different first letters keep one letter where the neighbor differs.
    expect(letterRange("Sabina", "Tom Waits", "Sade", "Ubago")).toBe("Sa – T");
  });

  it("collapses to one value when both ends become the same", () => {
    expect(letterRange("John Coltrane", "John Coltrane", "John Coltrane", "Kate Bush")).toBe("Jo");
    const p = plates(
      [artists("Janis Joplin", "John Coltrane"), artists("John Coltrane", "John Coltrane"), artists("John Coltrane", "John Coltrane"), artists("Kate Bush")],
      byArtist,
    );
    expect(p).toEqual([["J – Jo"], ["Jo"], ["Jo"], ["K"]]);
  });

  it("shows years whole", () => {
    expect(yearRange(1972, 1979)).toBe("1972 – 1979");
    expect(yearRange(1975, 1975)).toBe("1975");
    expect(yearRange(null, null)).toBe("No year");
  });
});

describe("plates on Ale's shelf (the plan's examples)", () => {
  it("matches every example", () => {
    const shelfPlates = plates(
      [
        artists("5 Seconds of Summer", "Aerosmith", "Almendra"),
        artists("Almendra", "B.B. King", "Barbra Streisand"),
        artists("Barbra Streisand", "Bob Marley", "Boney M."),
        artists("Bonnie Pointer", "Caifanes", "Charly García"),
        artists("Charly García", "Cream", "Daniel Santos"),
        artists("Daniel Santos", "El Gran Combo"),
      ],
      byArtist,
    );
    expect(shelfPlates.slice(0, 5)).toEqual([["# – Al"], ["Al – Ba"], ["Ba – Bo"], ["Bo – Ch"], ["Ch – Da"]]);
  });
});

describe("plates written tight for narrow compartments", () => {
  it("drops the spaces around the dash, and nothing else", () => {
    expect(tightRange("Ma – Mo")).toBe("Ma–Mo");
    expect(tightRange("1972 – 1979")).toBe("1972–1979");
    expect(tightRange("Jo")).toBe("Jo");
  });

  it("offers the tight form only where it's shorter", () => {
    const [, second] = fullOf([artists("Abba", "Madonna"), artists("Mariah Carey", "Morrissey"), artists("Nina Simone")], byArtist);
    expect(plateLines(second!, (g) => g, (n) => `${n} genres`)).toEqual([{ text: "Ma – Mo", tight: "Ma–Mo" }]);
    const [only] = fullOf([artists("Sabina", "Sting")], byArtist);
    expect(plateLines(only!, (g) => g, (n) => `${n} genres`)).toEqual([{ text: "S" }]);
    const settings: SortSettings = { levels: ["genre", "artist"], ignoreArticles: false };
    const [genre] = fullOf([[rec("Abba", { genre: "Pop" }), rec("Cher", { genre: "Pop" })]], settings);
    expect(plateLines(genre!, (g) => `${g}!`, (n) => `${n} genres`)).toEqual([{ lead: "Pop!", text: "A – C", tight: "A–C" }]);
  });
});

describe("plates", () => {
  it("shows one letter for a compartment entirely inside it", () => {
    expect(plates([artists("Abba", "Adele"), artists("Sabina", "Sting"), artists("Tom Waits")], byArtist)[1]).toEqual(["S"]);
  });

  it("handles the first and last compartments of a group", () => {
    const p = plates([artists("Abba", "Bjork"), artists("Bob Dylan", "Zappa")], byArtist);
    expect(p[0]).toEqual(["A – Bj"]);
    expect(p[1]).toEqual(["Bo – Z"]);
  });

  it("puts digits in the # bucket, which never takes a second character", () => {
    expect(plates([artists("10cc", "2Pac"), artists("38 Special", "Abba")], byArtist)).toEqual([["#"], ["# – A"]]);
  });

  it("ignores leading articles when that option is on", () => {
    const settings: SortSettings = { levels: ["artist"], ignoreArticles: true };
    expect(plates([artists("The Beatles", "Blondie"), artists("Los Lobos", "Lou Reed")], settings)).toEqual([["B"], ["L"]]);
  });

  it("drops Discogs disambiguation suffixes", () => {
    expect(plates([artists("Nirvana (2)", "Nina Simone")], byArtist)).toEqual([["N"]]);
  });

  it("labels years in full", () => {
    const settings: SortSettings = { levels: ["year"], ignoreArticles: false };
    const p = plates(
      [
        [rec("A", { year: 1965 }), rec("B", { year: 1972 })],
        [rec("C", { year: 1975 }), rec("D", { year: 1975 })],
        [rec("E", { year: 1990 }), rec("F", { year: null })],
      ],
      settings,
    );
    expect(p).toEqual([["1965 – 1972"], ["1975"], ["1990 – No year"]]);
  });

  it("shows the genre and the second level's range inside it", () => {
    const settings: SortSettings = { levels: ["genre", "artist"], ignoreArticles: false };
    const p = plates(
      [
        [rec("Abba", { genre: "Pop" }), rec("Madonna", { genre: "Pop" })],
        [rec("Aerosmith", { genre: "Rock" }), rec("Feist", { genre: "Rock" })],
        [rec("Fela Kuti", { genre: "Rock" }), rec("Zappa", { genre: "Rock" })],
      ],
      settings,
    );
    // P and N only count when they're in the same genre.
    expect(p[0]).toEqual(["Pop A – M"]);
    expect(p[1]).toEqual(["Rock A – Fe"]);
    expect(p[2]).toEqual(["Rock Fe – Z"]);
  });

  it("splits a compartment where one genre ends and another starts into two lines", () => {
    const settings: SortSettings = { levels: ["genre", "artist"], ignoreArticles: false };
    const p = plates(
      [[rec("Abba", { genre: "Pop" }), rec("Lily Allen", { genre: "Pop" })], [rec("Madonna", { genre: "Pop" }), rec("Zara Larsson", { genre: "Pop" }), rec("AC/DC", { genre: "Rock" }), rec("Blondie", { genre: "Rock" })], [rec("Bob Dylan", { genre: "Rock" })]],
      settings,
    );
    expect(p[1]).toEqual(["Pop M – Z", "Rock A – Bl"]);
  });

  it("summarizes three or more genres", () => {
    const settings: SortSettings = { levels: ["genre", "artist"], ignoreArticles: false };
    const p = plates([[rec("B.B. King", { genre: "Blues" }), rec("Miles Davis", { genre: "Jazz" }), rec("Juanes", { genre: "Latin" })]], settings);
    expect(p[0]).toEqual(["Blues – Latin", "3 genres"]);
  });

  it("uses artist as the second level when genre is the only one", () => {
    const settings: SortSettings = { levels: ["genre"], ignoreArticles: false };
    expect(plates([[rec("Abba", { genre: "Pop" }), rec("Cher", { genre: "Pop" })]], settings)[0]).toEqual(["Pop A – C"]);
  });

  it("uses years inside a genre when year is the second level", () => {
    const settings: SortSettings = { levels: ["genre", "year"], ignoreArticles: false };
    expect(plates([[rec("X", { genre: "Rock", year: 1965 }), rec("Y", { genre: "Rock", year: 1972 })]], settings)[0]).toEqual(["Rock 1965 – 1972"]);
  });

  it("keeps the full names for the tooltip and the compartment view", () => {
    const [plate] = fullOf([artists("5 Seconds of Summer", "Almendra")], byArtist);
    expect(plate?.full).toBe("5 Seconds of Summer – Almendra");
    const settings: SortSettings = { levels: ["genre", "artist"], ignoreArticles: false };
    const [g] = fullOf([[rec("Abba", { genre: "Pop" }), rec("Blondie", { genre: "Rock" })]], settings);
    expect(g?.full).toBe("Pop, Abba – Rock, Blondie");
  });

  it("never shows more than two letters, even when two letters can't tell neighbors apart", () => {
    const p = plates([artists("Santana", "Santo & Johnny"), artists("Santos", "Sting")], byArtist);
    for (const lines of p) for (const line of lines) for (const end of line.split(" – ")) expect(end.length).toBeLessThanOrEqual(2);
  });
});

describe("plates with a space or punctuation after the first letter", () => {
  /** Every end of every plate, in shelf order. */
  const ends = (p: string[][]) => p.flatMap((lines) => lines.flatMap((line) => line.split(" – ")));
  const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

  it("shows the first letter alone, because the shelf puts those names before every second letter", () => {
    expect(twoLetters("A Tribe Called Quest")).toBe("A");
    expect(twoLetters("a-ha")).toBe("A");
    expect(twoLetters("M.I.A.")).toBe("M");
    expect(twoLetters("D'Angelo")).toBe("D");
    expect(twoLetters("Aaliyah")).toBe("Aa");
    expect(twoLetters("¡Ay! Mamá")).toBe("Ay");
  });

  it("never reads backwards, inside a plate or from one plate to the next", () => {
    // a-ha is the demo's first artist: the collator sorts "A Tribe…" < "a-ha" < "Aaliyah" < "ABBA".
    const tribe = plates([artists("2Pac", "A Tribe Called Quest"), artists("a-ha", "Aaliyah"), artists("ABBA", "Adele")], byArtist);
    expect(tribe).toEqual([["# – A"], ["A – Aa"], ["Ab – Ad"]]);
    const cases = [
      tribe,
      plates([artists("Lorde", "M.I.A."), artists("Madonna", "Massive Attack"), artists("Metallica")], byArtist),
      plates([artists("Queen", "R.E.M."), artists("Radiohead", "Rush")], byArtist),
      plates([artists("Sting", "T. Rex"), artists("Talking Heads", "Tom Waits")], byArtist),
      plates([artists("A Perfect Circle", "Alice in Chains"), artists("Anthrax")], byArtist),
      // Articles ignored: "A Tribe Called Quest" sorts under T, and a-ha ends the first compartment.
      plates([artists("2Pac", "a-ha"), artists("Aaliyah", "ABBA"), artists("Adele", "A Tribe Called Quest")], { levels: ["artist"], ignoreArticles: true }),
    ];
    for (const p of cases) {
      const e = ends(p);
      for (let i = 1; i < e.length; i++) expect(collator.compare(e[i - 1]!, e[i]!), `${e[i - 1]} before ${e[i]} in ${JSON.stringify(p)}`).toBeLessThanOrEqual(0);
    }
  });
});
