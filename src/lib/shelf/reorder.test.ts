import { describe, expect, it } from "vitest";
import { arrowAfterMove } from "./reorder";

describe("arrowAfterMove", () => {
  it("hands focus to the other arrow when a shelf reaches the top or the bottom", () => {
    // Studio, second of three, moved down: it's last, and only its up arrow can move it now.
    expect(arrowAfterMove(2, 3, 1)).toBe("up");
    // Moved up to the top.
    expect(arrowAfterMove(0, 3, -1)).toBe("down");
    // Two shelves: either move reaches an end.
    expect(arrowAfterMove(1, 2, 1)).toBe("up");
    expect(arrowAfterMove(0, 2, -1)).toBe("down");
  });

  it("keeps focus on the arrow pressed while it can still move the shelf", () => {
    expect(arrowAfterMove(1, 3, 1)).toBeNull();
    expect(arrowAfterMove(1, 3, -1)).toBeNull();
    expect(arrowAfterMove(2, 5, -1)).toBeNull();
  });

  it("has nothing to hand over with a single shelf", () => {
    expect(arrowAfterMove(0, 1, 1)).toBeNull();
    expect(arrowAfterMove(0, 1, -1)).toBeNull();
  });
});
