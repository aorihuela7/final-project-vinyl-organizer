import { describe, expect, it } from "vitest";
import { translator, renderMsg, type Msg } from "@/i18n/core";
import { insertRecord, traverse, type LayoutRecord, type Placement, type SortSettings } from "@/lib/layout";
import { rec, shelf } from "@/lib/layout/test-helpers";
import { addedLine, addedNotice, pushedOffNamed, summarizeInsert } from "./insert-summary";
import { moveLine } from "./describe";

const byArtist: SortSettings = { levels: ["artist"], ignoreArticles: false };
const { t } = translator("en");
const say = (m: Msg) => renderMsg(t, m);

/** One shelf of `capacity` per compartment, filled as in the picture (one array of artists per compartment). */
function stateFrom(picture: string[][], capacity: number) {
  const slots = traverse([shelf({ rows: 1, cols: picture.length, defaultCapacity: capacity, name: "Bench" })], "lp");
  const records: LayoutRecord[] = [];
  const placement: Placement = new Map();
  picture.forEach((names, i) => {
    for (const name of names) {
      records.push(rec(name, { id: name, title: `${name} album` }));
      placement.set(name, slots[i]!.id);
    }
  });
  return { slots, records, placement, settings: byArtist };
}

const titleOf = (id: string) => `${id} album`;

describe("what adding a record says", () => {
  it("one move when it fits", () => {
    const state = stateFrom([["Abba"], []], 2);
    const result = insertRecord(state, rec("Beck", { id: "Beck" }), "minimum");
    const summary = summarizeInsert(result, "Beck");
    expect(summary).toEqual({ placed: true, movedCount: 1, pushedOff: [] });
    expect(say(addedNotice(summary, titleOf))).toBe("Record added. Just put it in: 1 move.");
  });

  it("counts the moves when a full compartment has to shift", () => {
    const state = stateFrom([["Abba", "Cher"], ["Doors"]], 2);
    const result = insertRecord(state, rec("Beck", { id: "Beck" }), "minimum");
    expect(say(addedNotice(summarizeInsert(result, "Beck"), titleOf))).toBe("Record added: 2 moves.");
  });

  it("never says “1 move” when the new record found no room", () => {
    // Full, and the new record sorts last: it's the one left over.
    const state = stateFrom([["Abba"]], 1);
    const result = insertRecord(state, rec("Zappa", { id: "Zappa" }), "minimum");
    const summary = summarizeInsert(result, "Zappa");
    expect(summary.placed).toBe(false);
    expect(summary.pushedOff).toEqual([]);
    expect(say(addedNotice(summary, titleOf))).toBe(
      "Record added, but it isn't on the shelf: there's no room. Make a shelf bigger in Shelves & order to place it.",
    );
  });

  it("names the record pushed off the shelves", () => {
    // Full, and the new record sorts first: the last record no longer fits.
    const state = stateFrom([["Cher", "Doors"]], 2);
    const result = insertRecord(state, rec("Abba", { id: "Abba" }), "minimum");
    const summary = summarizeInsert(result, "Abba");
    expect(summary).toEqual({ placed: true, movedCount: 2, pushedOff: ["Doors"] });
    expect(say(addedNotice(summary, titleOf))).toBe("Record added. “Doors album” no longer fits on your shelves.");
    expect(say(addedNotice({ ...summary, pushedOff: ["Doors", "Cher"] }, titleOf))).toBe("Record added. 2 records no longer fit on your shelves.");
  });

  it("knows which record it names besides the new one, for the Discogs link next to it", () => {
    expect(pushedOffNamed({ placed: true, movedCount: 2, pushedOff: ["Doors"] })).toBe("Doors");
    // Several are counted, not named; with no room for the new record nothing else is named; nor without a summary.
    expect(pushedOffNamed({ placed: true, movedCount: 3, pushedOff: ["Doors", "Cher"] })).toBeNull();
    expect(pushedOffNamed({ placed: false, movedCount: 0, pushedOff: [] })).toBeNull();
    expect(pushedOffNamed({ placed: true, movedCount: 1, pushedOff: [] })).toBeNull();
    expect(pushedOffNamed(null)).toBeNull();
  });
});

describe("the line kept in the dialog after adding", () => {
  const line = (...args: Parameters<typeof addedLine>) => addedLine(...args).map(say).join(" ");

  it("says where it went and what to do on the shelf", () => {
    expect(line({ placed: true, movedCount: 1, pushedOff: [] }, "Kind Of Blue", "Living room, row 3, column 3", titleOf)).toBe(
      "Added “Kind Of Blue” in Living room, row 3, column 3. Just put it in: 1 move.",
    );
    expect(line({ placed: true, movedCount: 3, pushedOff: [] }, "Kind Of Blue", "Living room, row 3, column 3", titleOf)).toBe(
      "Added “Kind Of Blue” in Living room, row 3, column 3. 3 moves to make.",
    );
  });

  it("says when there was no room, and what fell off", () => {
    expect(line({ placed: false, movedCount: 0, pushedOff: [] }, "Kind Of Blue", null, titleOf)).toBe("Added “Kind Of Blue”, but it isn't on the shelf: there's no room.");
    expect(line({ placed: true, movedCount: 2, pushedOff: ["Doors"] }, "Kind Of Blue", "Bench", titleOf)).toBe(
      "Added “Kind Of Blue” in Bench. “Doors album” no longer fits on your shelves.",
    );
  });

  it("speaks Spanish and Portuguese", () => {
    const summary = { placed: true, movedCount: 1, pushedOff: [] };
    expect(addedLine(summary, "Kind Of Blue", "Sala", titleOf).map((m) => renderMsg(translator("es").t, m)).join(" ")).toBe(
      "Agregaste “Kind Of Blue” en Sala. Solo ponlo en su lugar: 1 movimiento.",
    );
    expect(addedLine(summary, "Kind Of Blue", "Sala", titleOf).map((m) => renderMsg(translator("pt").t, m)).join(" ")).toBe(
      "Você adicionou “Kind Of Blue” em Sala. É só colocar no lugar: 1 mudança.",
    );
  });
});

describe("a line in a list of moves", () => {
  const slotName = (id: string) => (id.endsWith("0") ? "Bench, column 1" : "Bench, column 2");

  it("says where a new record goes, where a record moves, and which one comes off the shelves", () => {
    expect(moveLine({ recordId: "x", from: null, to: "s0:0:0" }, "Miles Davis, Kind Of Blue", slotName, t)).toBe("Miles Davis, Kind Of Blue: goes in Bench, column 1");
    expect(moveLine({ recordId: "x", from: "s0:0:0", to: "s0:0:1" }, "Cher, Believe", slotName, t)).toBe("Cher, Believe: from Bench, column 1 to Bench, column 2");
    expect(moveLine({ recordId: "x", from: "s0:0:1", to: null }, "Doors, L.A. Woman", slotName, t)).toBe("Doors, L.A. Woman: from Bench, column 2, off the shelves (no room)");
  });

  it("never reads “again” in Spanish or Portuguese", () => {
    const es = translator("es").t;
    const pt = translator("pt").t;
    const move = { recordId: "x", from: null, to: "s0:0:0" };
    expect(moveLine(move, "Miles Davis, Kind Of Blue", slotName, es)).toBe("Miles Davis, Kind Of Blue: va en Bench, column 1");
    expect(moveLine(move, "Miles Davis, Kind Of Blue", slotName, pt)).toBe("Miles Davis, Kind Of Blue: vai em Bench, column 1");
  });
});
