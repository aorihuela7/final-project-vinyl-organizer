import { expect, recordCard, test } from "./fixtures";

/** The demo works without an account: map, compartment view, record card, and search. */
test("a visitor tries the demo without signing up and finds a record", async ({ page, request }, testInfo) => {
  // Pick a real vinyl record from the demo collection to search for.
  const demo = (await (await request.get("/api/demo")).json()) as { records: Array<{ title: string; artist: string; media: string }> };
  const target = demo.records.find((r) => r.media === "vinyl" && r.title.length > 6 && /^[\w ]+$/.test(r.title))!;
  await page.goto("/");
  await page.getByRole("link", { name: "Try the demo collection" }).click();
  // One strip for the demo: what's on the shelves, that it lives only here, and "Sign up to save".
  const strip = page.getByRole("status").filter({ hasText: "It lives only in this browser." });
  await expect(strip).toHaveText(/^Demo ready: [\d,]+ LPs.* CDs\. It lives only in this browser\./, { timeout: 60_000 });
  await expect(strip.getByRole("button", { name: "Sign up to save" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Living room" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Studio" })).toBeVisible();
  // Two blocked compartments (the turntable).
  await expect(page.getByRole("region", { name: "Living room" }).getByText("Blocked")).toHaveCount(2);
  await page.screenshot({ path: `docs/screenshots/demo-map-${testInfo.project.name}.png`, fullPage: true });
  // ✕ hides only the "ready" part: the strip stays, with "Sign up to save".
  await strip.getByRole("button", { name: "Dismiss" }).click();
  const demoStrip = page.getByRole("status").filter({ hasText: "This demo lives only in this browser. Sign up to save it and to import your own collection." });
  await expect(demoStrip.getByRole("button", { name: "Sign up to save" })).toBeVisible();
  await expect(page.getByText(/^Demo ready/)).toHaveCount(0);

  // Search a record and see where it is and its neighbors.
  await page.getByLabel("Search for an artist or a title in your collection").fill(target.title);
  const result = page.getByRole("listbox", { name: "Search results" }).getByRole("option").first();
  await expect(result).toBeVisible();
  await result.click();
  const dialog = recordCard(page);
  await expect(dialog.getByText(/% in from the left/)).toBeVisible();
  await expect(dialog.getByText(/Just to the left|Just to the right/).first()).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Data provided by Discogs" })).toHaveAttribute("href", /discogs\.com\/release\//);
  // Covers load straight from Discogs' image host.
  const cover = dialog.locator("img").first();
  await expect(cover).toHaveAttribute("src", /^https:\/\/i\.discogs\.com\//);
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { timeout: 20_000 }).toBe(true);
  await page.screenshot({ path: `docs/screenshots/demo-search-${testInfo.project.name}.png` });

  // The compartment is highlighted on the map, and the tracklist loads from Discogs.
  await expect(dialog.getByRole("heading", { name: "Tracklist" })).toBeVisible();
  await dialog.getByRole("button", { name: "Show on the map" }).click();
  await expect(page.locator('[data-map] [data-found="true"]')).toHaveCount(1);

  // Open the compartment: the same drawing, and the records in order.
  await page.locator('[data-map] [data-found="true"]').click();
  await expect(page.getByRole("dialog").getByText("Records in this compartment, left to right")).toBeVisible();
  await page.screenshot({ path: `docs/screenshots/demo-compartment-${testInfo.project.name}.png` });
});
