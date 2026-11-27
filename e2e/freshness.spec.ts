import { expect, test } from "./fixtures";

/** The six-hour rule holds while a tab stays open, not only when the app opens. */
test("an open demo tab updates itself once its data is six hours old", async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install();
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  let demoRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/demo") demoRequests++;
  });

  // Coming back to the tab within six hours changes nothing.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(1000);
  expect(demoRequests).toBe(0);

  // Seven hours later, still open: coming back to it fetches the demo again.
  await page.clock.setSystemTime(new Date(Date.now() + 7 * 60 * 60 * 1000));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => demoRequests, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.locator("[data-map]")).toBeVisible();
});
