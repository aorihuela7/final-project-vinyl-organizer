import { describe, expect, it } from "vitest";
import { traverse, type Slot } from "@/lib/layout";
import { translator } from "@/i18n/core";
import { changeMedia, newFurniture, resizeFurniture, toShelfSpecs, type FurnitureConfig } from "./model";
import { builderCellLabel, compartmentLabel, offMapText, pickedLine, recordSummary, sectionNames, slotPlace, slotTitle } from "./describe";
import type { TemplateId } from "./templates";

const { t } = translator("en");

/** A shelf of a template for a format group, resized when rows and columns are given (stored rows: two per cube on CD cube shelves). */
function shelf(template: TemplateId, media: FurnitureConfig["media"], name: string, size?: { rows: number; cols: number }): FurnitureConfig {
  const f = newFurniture(template, 0, media, name);
  return size ? resizeFurniture(f, size.rows, size.cols) : f;
}

/** Every compartment of a shelf as the app describes it, in traversal order. */
function places(f: FurnitureConfig): string[] {
  return traverse(toShelfSpecs([f]), f.media).map((s) => slotPlace(s, f, t));
}

function slotAt(f: FurnitureConfig, row: number, col: number): Slot {
  const slot = traverse(toShelfSpecs([f]), f.media).find((s) => s.row === row && s.col === col);
  if (!slot) throw new Error(`No compartment at ${row}:${col}`);
  return slot;
}

describe("where a compartment is", () => {
  it("names rows and columns from 1 on a shelf of cubes", () => {
    const f = shelf("kallax_4x4", "lp", "Living room");
    expect(slotPlace({ row: 1, col: 2 }, f, t)).toBe("row 2, column 3");
    expect(slotTitle(slotAt(f, 1, 2), f, t)).toBe("Living room, row 2, column 3");
  });

  it("drops what doesn't apply: towers, single rows, crates, boxes, and a lone cube", () => {
    expect(places(shelf("tower_1x5", "lp", "Tower 1×5")).slice(0, 2)).toEqual(["shelf 1 from the top", "shelf 2 from the top"]);
    expect(places(shelf("custom", "lp", "Bench", { rows: 1, cols: 3 }))).toEqual(["column 1", "column 2", "column 3"]);
    expect(places(shelf("crates", "lp", "Crates in a row"))[3]).toBe("crate 4");
    expect(places(shelf("record_box", "single", "Singles box"))).toEqual(["box 1", "box 2", "box 3"]);
    const cube = shelf("custom", "lp", "Cube shelf 1×1", { rows: 1, cols: 1 });
    expect(slotTitle(slotAt(cube, 0, 0), cube, t)).toBe("Cube shelf 1×1");
  });
});

describe("CD shelves built from cubes, two rows of CDs per cube", () => {
  it("counts cubes, not rows of CDs, and says which of the cube's two rows", () => {
    // A 5×5 for CDs is stored as 10 rows of CDs: the fourth one is the bottom row of the second row of cubes.
    const f = shelf("kallax_5x5", "cd", "CD shelf 5×5");
    expect(f.rows).toBe(10);
    expect(slotPlace({ row: 3, col: 0 }, f, t)).toBe("row 2, column 1, bottom row of CDs");
    expect(slotPlace({ row: 0, col: 4 }, f, t)).toBe("row 1, column 5, top row of CDs");
    expect(slotTitle(slotAt(f, 9, 4), f, t)).toBe("CD shelf 5×5, row 5, column 5, bottom row of CDs");
  });

  it("says shelf from the top in a tower, column in a single row of cubes, and only the row in a lone cube", () => {
    const tower = shelf("tower_1x5", "cd", "Studio");
    expect(tower.rows).toBe(10);
    expect(places(tower).slice(0, 4)).toEqual([
      "shelf 1 from the top, top row of CDs",
      "shelf 1 from the top, bottom row of CDs",
      "shelf 2 from the top, top row of CDs",
      "shelf 2 from the top, bottom row of CDs",
    ]);
    const low = shelf("custom", "cd", "CD shelf 3×1", { rows: 2, cols: 3 });
    expect(slotPlace({ row: 1, col: 2 }, low, t)).toBe("column 3, bottom row of CDs");
    // One cube holds two compartments, so the title names the row.
    const cube = shelf("custom", "cd", "CD shelf 1×1", { rows: 2, cols: 1 });
    expect(places(cube)).toEqual(["top row of CDs", "bottom row of CDs"]);
    expect(slotTitle(slotAt(cube, 1, 0), cube, t)).toBe("CD shelf 1×1, bottom row of CDs");
  });

  it("describes a half cube at the bottom (an odd number of rows of CDs) as its top row", () => {
    const f = shelf("tower_1x5", "cd", "Studio", { rows: 3, cols: 1 });
    expect(places(f)).toEqual(["shelf 1 from the top, top row of CDs", "shelf 1 from the top, bottom row of CDs", "shelf 2 from the top, top row of CDs"]);
  });

  it("keeps rows of CDs as they are in crates and boxes, which hold a single row each", () => {
    expect(places(shelf("crates", "cd", "Crates in a row"))[0]).toBe("crate 1");
    // Back to LPs, the rows of cubes are joined again and described as before.
    expect(places(changeMedia(shelf("kallax_4x4", "cd", "Cube shelf 4×4"), "lp"))[5]).toBe("row 2, column 2");
  });

  it("speaks Spanish and Portuguese too", () => {
    const f = shelf("kallax_5x5", "cd", "CD shelf 5×5");
    expect(slotPlace({ row: 3, col: 0 }, f, translator("es").t)).toBe("fila 2, columna 1, fila de CD de abajo");
    expect(slotPlace({ row: 2, col: 1 }, f, translator("pt").t)).toBe("linha 2, coluna 2, linha de CDs de cima");
  });
});

describe("why a record is off the map, and the line said when it's picked", () => {
  const en = translator("en");

  it("says the same three reasons as the map's banners, short for search and with what to do for the card", () => {
    expect(offMapText({ kind: "noShelf", media: "cd" }, en, "short")).toBe("Off the map until you add a CD shelf");
    expect(offMapText({ kind: "noShelf", media: "single" }, en, "long")).toBe("Off the map until you add a singles shelf");
    expect(offMapText({ kind: "outsideSections", media: "lp", sections: ["genre:Jazz", "genre:Rock"] }, en, "short")).toBe(
      "Off the map: no shelf for records outside Jazz and Rock",
    );
    expect(offMapText({ kind: "outsideSections", media: "lp", sections: ["genre:Jazz"] }, en, "long")).toBe(
      "No shelf holds LPs outside Jazz. Set the section of one LP shelf to “Everything else”.",
    );
    expect(offMapText({ kind: "noRoom", media: "lp" }, en, "short")).toBe("Not on the shelf: it doesn't fit");
    expect(offMapText({ kind: "noRoom", media: "lp" }, en, "long")).toBe("It doesn't fit on your shelves. Add a shelf or raise the capacity.");
  });

  it("names sections in the language, genres translated", () => {
    const es = translator("es");
    expect(sectionNames(["genre:Folk, World, & Country", "genre:Jazz"], es.locale, es.list)).toBe("Folk, world y country y Jazz");
    expect(offMapText({ kind: "outsideSections", media: "cd", sections: ["genre:Jazz"] }, translator("pt"), "short")).toBe(
      "Fora do mapa: não há estante para os discos fora de Jazz",
    );
  });

  it("sums up a picked record in one line: where it is, or why it's off the map", () => {
    const f = shelf("kallax_4x4", "lp", "Living room");
    const location = { slot: slotAt(f, 0, 1), indexInSlot: 36, totalInSlot: 67 };
    expect(recordSummary({ title: "The Best Of Bread" }, location, f, null, en)).toBe("The Best Of Bread: Living room, row 1, column 2, record 37 of 67");
    expect(recordSummary({ title: "Ghost Town" }, null, undefined, { kind: "noShelf", media: "single" }, en)).toBe(
      "Ghost Town: Off the map until you add a singles shelf",
    );
  });
});

describe("the names of compartments as buttons", () => {
  it("say the plate as it reads, the range it stands for, and how full the compartment is", () => {
    expect(compartmentLabel({ place: "row 1, column 1", plate: "A – Ba", range: "a-ha – Babasonicos", count: 67, capacity: 80 }, t)).toBe(
      "row 1, column 1: A – Ba (a-ha – Babasonicos), 67 of 80 records. Open the compartment",
    );
  });

  it("say a range once when the plate reads it in full, and over capacity before what pressing does", () => {
    expect(compartmentLabel({ place: "row 2, column 1", plate: "1972 – 1979", range: "1972 – 1979", count: 85, capacity: 80 }, t)).toBe(
      "row 2, column 1: 1972 – 1979, 85 of 80 records, over capacity. Open the compartment",
    );
  });

  it("give an empty compartment its count, as its badge shows it, and word one record right", () => {
    expect(compartmentLabel({ place: "row 4, column 4", plate: null, range: null, count: 0, capacity: 80 }, t)).toBe(
      "row 4, column 4, empty, 0 of 80 records. Open the compartment",
    );
    expect(compartmentLabel({ place: "box 1", plate: null, range: null, count: 0, capacity: 1 }, t)).toBe("box 1, empty, 0 of 1 record. Open the compartment");
  });

  it("read the same way in Spanish and Portuguese", () => {
    const es = translator("es").t;
    const pt = translator("pt").t;
    expect(compartmentLabel({ place: "fila 1, columna 2", plate: "Ba – Ch", range: "Babasonicos – Charly García", count: 1, capacity: 1 }, es)).toBe(
      "fila 1, columna 2: Ba – Ch (Babasonicos – Charly García), 1 de 1 disco. Abrir el compartimiento",
    );
    expect(compartmentLabel({ place: "linha 4, coluna 4", plate: null, range: null, count: 0, capacity: 80 }, pt)).toBe(
      "linha 4, coluna 4, vazio, 0 de 80 discos. Abrir o nicho",
    );
  });

  it("number the builder's compartments in the order records flow, and leave blocked ones out of it", () => {
    expect(builderCellLabel({ place: "row 2, column 1", blocked: false, capacity: null, order: 5 }, t)).toBe("row 2, column 1: available, number 5 in the order");
    expect(builderCellLabel({ place: "row 4, column 1", blocked: false, capacity: 5, order: 13 }, t)).toBe(
      "row 4, column 1: available, capacity 5, number 13 in the order",
    );
    expect(builderCellLabel({ place: "row 2, column 2", blocked: true, capacity: null, order: null }, t)).toBe("row 2, column 2: blocked");
    expect(builderCellLabel({ place: "fila 2, columna 1", blocked: false, capacity: null, order: 5 }, translator("es").t)).toBe(
      "fila 2, columna 1: disponible, número 5 en el orden",
    );
  });
});

describe("pickedLine", () => {
  const summary = () => "The Best Of Bread: Living room, row 1, column 2, record 37 of 67";

  it("says the record picked next to the map with the mouse, the rail, or a button that keeps focus", () => {
    expect(pickedLine(summary, { nextToMap: true, touring: false, cardFocused: false })).toBe(summary());
  });

  it("stays quiet when the pick took focus to the card, whose heading says it already", () => {
    expect(pickedLine(summary, { nextToMap: true, touring: false, cardFocused: true })).toBe("");
  });

  it("stays quiet in a phone's sheet and while the tour shows its example", () => {
    expect(pickedLine(summary, { nextToMap: false, touring: false, cardFocused: false })).toBe("");
    expect(pickedLine(summary, { nextToMap: true, touring: true, cardFocused: false })).toBe("");
  });
});
