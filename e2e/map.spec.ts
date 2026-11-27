import { expect, recordCard, test } from "./fixtures";

/**
 * CD shelves built from cubes hold two rows of CDs per cube: places are told
 * and drawn in cubes, the found record is pointed at, and the map's format
 * groups follow the user's order of shelves. In the browser demo, whose
 * Studio is a tower of five cubes for CDs.
 */
test("CD shelves are told and drawn in cubes, and the map follows the order of shelves", async ({ page, request }) => {
  test.setTimeout(120_000);
  // A CD from the demo whose title finds only itself (the search wants every word somewhere in artist, title, label, or year).
  type DemoRecord = { title: string; artist: string; label: string | null; year: number | null; format_group: string };
  const demo = (await (await request.get("/api/demo")).json()) as { records: DemoRecord[] };
  const fold = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const finds = (q: string) => {
    const words = fold(q).split(/\s+/);
    return demo.records.filter((r) => words.every((w) => fold(`${r.artist} ${r.title} ${r.label ?? ""} ${r.year ?? ""}`).includes(w))).length;
  };
  const cd = demo.records.find((r) => r.format_group === "cd" && /^\w{3,}( \w{3,})+$/.test(r.title) && finds(r.title) === 1)!;

  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });

  // The tower's ten rows of CDs are drawn as five cubes of two rows each.
  const studio = page.getByRole("region", { name: "Studio" });
  await expect(studio.locator("[data-cube]")).toHaveCount(5);
  await expect(studio.locator("[data-cube] [data-slot]")).toHaveCount(10);

  // Search and the record card count cubes from the top and say which of the cube's two rows.
  const place = /Studio, shelf [1-5] from the top, (top|bottom) row of CDs/;
  await page.getByLabel("Search for an artist or a title in your collection").fill(cd.title);
  const option = page.getByRole("listbox", { name: "Search results" }).getByRole("option").first();
  await expect(option).toContainText(new RegExp(`${place.source}, about \\d+% in from the left`));
  await option.click();
  await expect(recordCard(page).locator("header h2")).toHaveText(new RegExp(`^${place.source}$`));
  // On the map, its compartment is outlined and the record itself pointed at.
  await expect(page.locator('[data-map] [data-found="true"] [data-locator]')).toHaveCount(1);
  if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");

  // The builder counts rows of cubes, and names each row of CDs in its cube.
  await page.getByRole("button", { name: "Shelves & order" }).click();
  await page.getByRole("article", { name: "Studio" }).getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("spinbutton", { name: "Rows of cubes" })).toHaveValue("5");
  await page.getByRole("button", { name: "shelf 2 from the top, bottom row of CDs: available" }).click();
  await expect(page.getByRole("button", { name: "shelf 2 from the top, bottom row of CDs: blocked" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();

  // The CD shelf moved to the top: the map shows the CDs first.
  await page.getByRole("button", { name: "Move Studio up" }).click();
  await page.getByRole("button", { name: "Generate map" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).click();
  await expect(page.getByText(/^Map updated/)).toBeVisible();
  await expect(page.locator("[data-map] > section").first()).toHaveAttribute("aria-label", "CDs");
  await expect(page.locator("[data-map] > section").nth(1)).toHaveAttribute("aria-label", "LPs (12″ and 10″)");
  await expect(studio.getByText("Blocked")).toHaveCount(1);
});
