import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/shelf/templates";
import { MINI_BOX, miniSize } from "./mini";

describe("miniSize", () => {
  it("keeps the templates' cubes at 11 or 12 px, inside the box", () => {
    for (const t of TEMPLATES) {
      const size = miniSize(t.rows, t.cols, t.kind === "box" ? 1.25 : 1);
      expect(size.cell, t.id).toBeGreaterThanOrEqual(11);
      expect(size.cell, t.id).toBeLessThanOrEqual(12);
      expect(size.width, t.id).toBeLessThanOrEqual(MINI_BOX);
      expect(size.height, t.id).toBeLessThanOrEqual(MINI_BOX);
    }
    expect(miniSize(4, 4)).toEqual({ cell: 12, gap: 2, width: 62, height: 62 });
    expect(miniSize(5, 5)).toEqual({ cell: 11, gap: 2, width: 71, height: 71 });
  });

  it("shrinks wide and tall shelves to fit, so a card's name keeps its room", () => {
    for (const [rows, cols] of [
      [1, 20],
      [20, 1],
      [20, 20],
      [4, 13],
    ] as const) {
      const size = miniSize(rows, cols);
      expect(size.width, `${rows}×${cols}`).toBeLessThanOrEqual(MINI_BOX + 1e-9);
      expect(size.height, `${rows}×${cols}`).toBeLessThanOrEqual(MINI_BOX + 1e-9);
      expect(size.cell).toBeGreaterThan(0);
    }
    // Many cubes: 1 px between them, and cubes under 5 px aren't rounded down to nothing.
    expect(miniSize(20, 20)).toMatchObject({ gap: 1, cell: 2.25, width: 72, height: 72 });
    // Crates are wider than tall.
    expect(miniSize(1, 4, 1.25)).toEqual({ cell: 11, gap: 2, width: 69, height: 19 });
  });
});
