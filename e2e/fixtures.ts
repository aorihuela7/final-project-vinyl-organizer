import { test as base, type BrowserContext, type Locator, type Page } from "@playwright/test";

/** Answers the guided tour offer in advance, so it doesn't cover the screens these tests drive. */
export async function skipTour(target: Page | BrowserContext) {
  await target.addInitScript(() => {
    try {
      localStorage.setItem("ro:tour", "dismissed");
    } catch {
      // nothing to do
    }
  });
}

export const test = base.extend({
  page: async ({ page }, provide) => {
    await skipTour(page);
    await provide(page);
  },
});

export { expect } from "@playwright/test";

/** The record card: a column next to the map on larger screens, a bottom sheet on phones. */
export const recordCard = (page: Page) => page.locator("[data-record-card]");

/**
 * How far, in pixels, a drawing's locator (the marker above the found record and the tick on the floor under it)
 * is from the middle of that record. Records near the wall stand upright, so both should be on it.
 */
export function locatorMiss(drawing: Locator) {
  return drawing.evaluate((root) => {
    const middle = (selector: string) => {
      const box = root.querySelector(selector)!.getBoundingClientRect();
      return box.left + box.width / 2;
    };
    const record = middle("[data-found-record]");
    return { marker: Math.abs(middle("[data-locator]") - record), tick: Math.abs(middle("[data-locator-tick]") - record) };
  });
}
