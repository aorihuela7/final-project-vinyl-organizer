import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersReducedMotion, scrollBehavior } from "./motion";

/** A browser window whose media query for reduced motion answers `reduce`. */
function stubWindow(reduce: boolean) {
  const queries: string[] = [];
  vi.stubGlobal("window", {
    matchMedia: (query: string) => {
      queries.push(query);
      return { matches: reduce && query === "(prefers-reduced-motion: reduce)" };
    },
  });
  return queries;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scrolling and the reduced motion setting", () => {
  it("scrolls smoothly when motion is fine", () => {
    const queries = stubWindow(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(scrollBehavior()).toBe("smooth");
    expect(queries).toContain("(prefers-reduced-motion: reduce)");
  });

  it("jumps when the user asked for less motion", () => {
    stubWindow(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(scrollBehavior()).toBe("auto");
  });

  it("asks again every time, so a setting changed while the page is open counts", () => {
    stubWindow(false);
    expect(scrollBehavior()).toBe("smooth");
    stubWindow(true);
    expect(scrollBehavior()).toBe("auto");
  });

  it("never fails without a window (server rendering) or without matchMedia", () => {
    expect(prefersReducedMotion()).toBe(false);
    vi.stubGlobal("window", {});
    expect(scrollBehavior()).toBe("smooth");
  });
});
