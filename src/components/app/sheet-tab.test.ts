import { describe, expect, it } from "vitest";
import { sheetTab } from "./sheet-tab";

describe("Tab in a sheet", () => {
  it("wraps around at its ends", () => {
    expect(sheetTab("last", false)).toBe("first");
    expect(sheetTab("first", true)).toBe("last");
    expect(sheetTab("panel", true)).toBe("last");
    // Elsewhere the browser's next element is already inside.
    expect(sheetTab("between", false)).toBeNull();
    expect(sheetTab("between", true)).toBeNull();
    expect(sheetTab("first", false)).toBeNull();
    expect(sheetTab("panel", false)).toBeNull();
    // A sheet with one button keeps focus on it.
    expect(sheetTab("only", false)).toBe("first");
    expect(sheetTab("only", true)).toBe("first");
  });

  it("goes to the end from a heading the app focused before the first button, instead of to the page behind", () => {
    // The record card's heading comes before its Close button.
    expect(sheetTab("before", true)).toBe("last");
    expect(sheetTab("before", false)).toBeNull();
    expect(sheetTab("after", false)).toBe("first");
    expect(sheetTab("after", true)).toBeNull();
  });

  it("brings focus back in when what had it went away", () => {
    expect(sheetTab("outside", false)).toBe("first");
    expect(sheetTab("outside", true)).toBe("last");
  });
});
