import { describe, expect, it } from "vitest";
import { buildIndex, initialLayout, traverse, type LayoutRecord, type SortSettings } from "@/lib/layout";
import { rec, shelf } from "@/lib/layout/test-helpers";
import { RAIL_MIN_BUTTON, railButtons, railKind, railPosition, railSegments } from "./rail";

function indexFor(records: LayoutRecord[], settings: SortSettings) {
  const shelves = [shelf({ rows: 1, cols: 4, defaultCapacity: 10 })];
  const { placement } = initialLayout(records, shelves, settings, 0);
  return buildIndex(records, placement, traverse(shelves, "lp"), settings);
}

describe("railSegments", () => {
  it("makes one letter per segment, with # for digits, sized by records", () => {
    const settings: SortSettings = { levels: ["artist"], ignoreArticles: false };
    const index = indexFor([rec("2Pac"), rec("Abba"), rec("Adele"), rec("Blondie"), rec("Álvaro")], settings);
    const segs = railSegments(index, settings);
    expect(segs.map((s) => [s.key, s.count])).toEqual([
      ["#", 1],
      ["A", 3],
      ["B", 1],
    ]);
    expect(segs[1]!.start).toBe(1);
  });

  it("works the segments out once per index and first level", () => {
    const byArtist: SortSettings = { levels: ["artist"], ignoreArticles: false };
    const index = indexFor([rec("Abba"), rec("Blondie")], byArtist);
    const segments = railSegments(index, byArtist);
    // Settings made again at every render: the same segments.
    expect(railSegments(index, { ...byArtist })).toBe(segments);
    // Another first level reads the index again.
    expect(railSegments(index, { levels: ["genre", "artist"], ignoreArticles: false }).map((s) => s.key)).toEqual(["Rock"]);
    // A new index (new records or shelves) is worked out on its own.
    expect(railSegments(indexFor([rec("Cream")], byArtist), byArtist).map((s) => s.key)).toEqual(["C"]);
  });

  it("uses genre names when genre comes first", () => {
    const settings: SortSettings = { levels: ["genre", "artist"], ignoreArticles: false };
    const index = indexFor([rec("A", { genre: "Rock" }), rec("B", { genre: "Jazz" }), rec("C", { genre: "Rock" })], settings);
    expect(railSegments(index, settings).map((s) => [s.key, s.kind, s.count])).toEqual([
      ["Jazz", "genre", 1],
      ["Rock", "genre", 2],
    ]);
  });

  it("uses decades for year, with unknown years last", () => {
    const settings: SortSettings = { levels: ["year"], ignoreArticles: false };
    const index = indexFor([rec("A", { year: 1975 }), rec("B", { year: 1979 }), rec("C", { year: 1984 }), rec("D", { year: null })], settings);
    expect(railSegments(index, settings).map((s) => [s.key, s.count])).toEqual([
      ["1970", 2],
      ["1980", 1],
      ["", 1],
    ]);
  });

  it("names what its segments are, as the tour says: letters, genres, or decades", () => {
    expect(railKind("artist")).toBe("letter");
    expect(railKind("title")).toBe("letter");
    expect(railKind("label")).toBe("letter");
    expect(railKind("genre")).toBe("genre");
    expect(railKind("year")).toBe("decade");
    for (const level of ["artist", "title", "label", "genre", "year"] as const) {
      const levels: SortSettings["levels"] = level === "artist" ? ["artist"] : [level, "artist"];
      const s: SortSettings = { levels, ignoreArticles: false };
      const segs = railSegments(indexFor([rec("A", { year: 1975, label: "L" }), rec("B", { year: 1984, label: "M" })], s), s);
      expect(new Set(segs.map((seg) => seg.kind))).toEqual(new Set([railKind(level)]));
    }
  });

  it("places the marker at the record's share of its group", () => {
    const settings: SortSettings = { levels: ["artist"], ignoreArticles: false };
    const records = [rec("A"), rec("B"), rec("C"), rec("D")];
    const index = indexFor(records, settings);
    expect(railPosition(index, records[0]!.id)).toBe(0.125);
    expect(railPosition(index, records[3]!.id)).toBe(0.875);
    expect(railPosition(index, "missing")).toBeNull();
  });
});

describe("railButtons: every button says what it holds and is a fingertip wide", () => {
  const letters = (counts: Record<string, number>) => Object.entries(counts).map(([label, count]) => ({ label, count }));
  const shown = (buttons: ReturnType<typeof railButtons>) => buttons.map((b) => b.label);
  const widths = (segments: Array<{ count: number }>, buttons: ReturnType<typeof railButtons>, width: number) => {
    const total = segments.reduce((n, s) => n + s.count, 0);
    return buttons.map((b) => (b.count / total) * width);
  };

  it("keeps one button per segment when every label fits", () => {
    const segments = letters({ A: 10, B: 10, C: 10 });
    expect(railButtons(segments, 300)).toEqual([
      { first: 0, last: 0, count: 10, label: "A" },
      { first: 1, last: 1, count: 10, label: "B" },
      { first: 2, last: 2, count: 10, label: "C" },
    ]);
  });

  it("merges a run of narrow letters into one range button that jumps to the first of them", () => {
    // 4 px a record: N, O, P, Q get 12 px each, together 48 px, room for "N–Q".
    const segments = letters({ M: 40, N: 3, O: 3, P: 3, Q: 3, R: 48 });
    const buttons = railButtons(segments, 400);
    expect(shown(buttons)).toEqual(["M", "N–Q", "R"]);
    expect(buttons[1]).toMatchObject({ first: 1, last: 4, count: 12 });
  });

  it("splits a long run into several ranges, each wide enough to say its range", () => {
    // 4 px a record: N to Z get 120 px together, room for three ranges, not one button for all of them.
    const segments = letters({ M: 70, N: 3, O: 2, P: 3, Q: 1, R: 5, S: 4, T: 4, U: 1, V: 4, W: 1, X: 1, Y: 1 });
    const buttons = railButtons(segments, 400);
    expect(shown(buttons)).toEqual(["M", "N–P", "Q–S", "T–Y"]);
    for (const w of widths(segments, buttons, 400).slice(1)) expect(w).toBeGreaterThanOrEqual(30);
  });

  it("lets a run that can't say its range join the button before it", () => {
    // 2.9 px a record: N to Q get 26 px, room for a letter but not for "N–Q" (about 30 px), so M takes them: "M–Q".
    const segments = letters({ M: 37, N: 3, O: 2, P: 2, Q: 2, R: 54 });
    const buttons = railButtons(segments, 290);
    expect(shown(buttons)).toEqual(["M–Q", "R"]);
    expect(buttons[0]).toMatchObject({ first: 0, last: 4 });
  });

  it("lets a group too narrow for a fingertip join the button before it", () => {
    const segments = letters({ S: 45, T: 45, U: 1, V: 9 });
    // 200 px: U is 2 px and V 18 px, together still under 24 px: they join T, which says "T–V".
    const buttons = railButtons(segments, 200);
    expect(shown(buttons)).toEqual(["S", "T–V"]);
    expect(buttons[1]).toMatchObject({ first: 1, last: 3, count: 55 });
  });

  it("keeps the label of the button a narrow group joins when the range doesn't fit", () => {
    const segments = letters({ S: 60, T: 12, U: 1 });
    // T is 27 px: its letter fits, "T–U" (about 30 px) doesn't.
    expect(shown(railButtons(segments, 165))).toEqual(["S", "T"]);
  });

  it("at the start of the rail, a narrow group joins the button after it", () => {
    const segments = letters({ "#": 1, A: 50, B: 49 });
    const buttons = railButtons(segments, 100);
    expect(buttons[0]).toMatchObject({ first: 0, last: 1, count: 51, label: "#–A" });
    // Too narrow for "#–A": the letter that has room.
    expect(shown(railButtons(letters({ "#": 1, A: 28, B: 71 }), 100))).toEqual(["A", "B"]);
  });

  it("makes every button at least a fingertip wide, with a label, on a phone-sized rail", () => {
    // A collection like the demo's LPs: big letters and many small ones.
    const segments = letters({ A: 59, B: 70, C: 60, D: 20, E: 40, F: 30, G: 45, H: 15, I: 5, J: 70, K: 20, L: 90, M: 80, N: 15, O: 10, P: 25, Q: 1, R: 60, S: 70, T: 41, U: 8, V: 30, W: 12, X: 1, Y: 5, Z: 4 });
    const buttons = railButtons(segments, 358);
    for (const w of widths(segments, buttons, 358)) expect(w).toBeGreaterThanOrEqual(RAIL_MIN_BUTTON);
    for (const b of buttons) expect(b.label).not.toBe("");
    // Every segment is in exactly one button, in order.
    expect(buttons[0]!.first).toBe(0);
    expect(buttons[buttons.length - 1]!.last).toBe(segments.length - 1);
    buttons.slice(1).forEach((b, i) => expect(b.first).toBe(buttons[i]!.last + 1));
    expect(buttons.length).toBeLessThan(segments.length);
  });

  it("gives genres their first name instead of a range", () => {
    const segments = [
      { label: "Rock", count: 90 },
      { label: "Jazz", count: 3 },
      { label: "Latin", count: 3 },
      { label: "Pop", count: 4 },
    ];
    // 400 px: the three small genres get 40 px together, one button named by the first of them (no "Jazz–Pop").
    expect(shown(railButtons(segments, 400, { ranges: false }))).toEqual(["Rock", "Jazz"]);
  });

  it("keeps one button per segment before the rail is measured", () => {
    expect(railButtons(letters({ A: 1, B: 1 }), 0)).toHaveLength(2);
  });
});
