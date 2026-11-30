import type { Locator, Page } from "@playwright/test";
import { expect, recordCard, test } from "./fixtures";

/**
 * The look that holds the app together: every dialog with the same walnut
 * header and no focus frame around it, the rail drawing its own focus ring, no
 * page wider than a small phone in any language, and search results that fit
 * the room under the field. On a shelf seeded in this browser (no server, no
 * Discogs): Bench, 4 rows of 3, with 60 records by one artist and 20 others.
 */

const OTHERS = [
  "Abba", "Bjork", "Cerati", "Divididos", "Enanitos Verdes", "Hermetica", "Illya Kuryaki", "Jaguares", "Kevin Johansen", "La Renga",
  "Mana", "Nirvana", "Oasis", "Patricio Rey", "Queen", "Radiohead", "Soda Stereo", "Toto", "Vilma Palma", "Zoe",
];

async function seed(page: Page, locale = "en") {
  const list = [
    ...Array.from({ length: 60 }, (_, i) => ({ artist: "Fito Páez", title: `Disco ${String(i + 1).padStart(2, "0")}` })),
    ...OTHERS.map((artist) => ({ artist, title: `Lo mejor de ${artist}` })),
  ];
  const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  list.sort((a, b) => collator.compare(a.artist, b.artist) || collator.compare(a.title, b.title));
  const records = list.map(({ artist, title }, i) => ({
    id: `v${i}`,
    discogs_release_id: 710_000 + i,
    discogs_instance_id: 810_000 + i,
    artist,
    title,
    year: 1990,
    label: "Sello",
    genre: "Rock",
    styles: [],
    format_name: "Vinyl",
    format_qty: 1,
    format_descriptions: ["LP", "Album"],
    media: "vinyl",
    size_inches: 12,
    format_group: "lp",
    cover_url: null,
    thumb_url: null,
    discogs_url: `https://www.discogs.com/release/${710_000 + i}`,
    date_added: null,
    origin: "import",
  }));
  // 7 in each of the first eight compartments, 6 in the last four.
  const placement = records.map((r, i): [string, string] => {
    const slot = i < 56 ? Math.floor(i / 7) : 8 + Math.floor((i - 56) / 6);
    return [r.id, `0:${Math.floor(slot / 3)}:${slot % 3}`];
  });
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: {
      furniture: [{ key: "f0", name: "Bench", template: "custom", media: "lp", rows: 4, cols: 3, traversal: "rows", defaultCapacity: 20, sortIndex: 0, compartments: [] }],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 },
    },
    placement,
    events: [],
    locations: [],
  };
  await page.context().addCookies([{ name: "locale", value: locale, url: "http://localhost:3000" }]);
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
  // Record cards ask Discogs for the tracklist: an empty one.
  await page.route(/\/api\/discogs\/release\/\d+$/, (route) => route.fulfill({ json: { tracklist: [] } }));
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
}

/** The page's focus ring is an ink outline with a paper halo: a box shadow in paper. */
const paperHalo = (target: Locator) => target.evaluate((el) => getComputedStyle(el).boxShadow.includes("rgb(251, 250, 246)"));

/** A dialog's Close in its walnut band: the outlined pill in the band's light color (on-walnut). */
async function expectWalnutClose(dialog: Locator) {
  const close = dialog.getByRole("button", { name: "Close" }).first();
  await expect(close).toHaveCSS("color", "rgb(241, 228, 210)");
  await expect(close).toHaveCSS("border-top-style", "solid");
}

test("every dialog wears the same walnut header with an outlined Close, and none gets a focus frame", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page);

  // Add a new record: once a paper header with plain "Close".
  await page.getByRole("button", { name: "+ Add a new record" }).first().press("Enter");
  const add = page.getByRole("dialog", { name: "Add a new record" });
  await expect(add).toBeVisible();
  await expectWalnutClose(add);
  await page.keyboard.press("Escape");
  await expect(add).toHaveCount(0);

  // A compartment opened with the keyboard: the panel itself takes focus, with no frame around it.
  await page.locator("[data-map] [data-slot] [tabindex='0']").first().press("Enter");
  // The dialog is the sheet's panel.
  const compartment = page.getByRole("dialog");
  await expect(compartment).toBeVisible();
  await expect(compartment).toBeFocused();
  expect(await compartment.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  await expect(compartment).toHaveCSS("outline-style", "none");
  expect(await paperHalo(compartment)).toBe(false);
  await expectWalnutClose(compartment);
  await page.keyboard.press("Escape");
  await expect(compartment).toHaveCount(0);

  // On a phone, the record card is a sheet with the same band.
  if (testInfo.project.name === "mobile") {
    await page.getByRole("combobox", { name: "Search for an artist or a title in your collection" }).fill("abba");
    await page.getByRole("listbox").getByRole("option").first().click();
    await expect(recordCard(page)).toBeVisible();
    await expectWalnutClose(page.getByRole("dialog"));
  }
});

test("the rail and its marker draw their own focus rings, not the page's", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Keyboard.");
  await seed(page);
  // Keyboard first, so focus shows as it does for someone tabbing through.
  await page.keyboard.press("Shift");
  const segment = page.getByRole("toolbar").getByRole("button").first();
  await segment.focus();
  // Inside the brass (its rounded, clipped edge would hide a ring outside), with no paper halo.
  await expect(segment).toHaveCSS("outline-offset", "-3px");
  await expect(segment).toHaveCSS("outline-style", "solid");
  expect(await paperHalo(segment)).toBe(false);
  // The marker rings its pill, not its whole 44 px hit area.
  const marker = page.locator("[data-map] [data-rail-marker]").first();
  await marker.focus();
  await expect(marker).toHaveCSS("outline-style", "none");
  expect(await paperHalo(marker)).toBe(false);
});

test("no page is wider than a small phone, in English, Spanish, or Portuguese", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Phones.");
  test.setTimeout(180_000);
  const words = {
    en: { setup: "Shelves & order", edit: "Edit" },
    es: { setup: "Repisas y orden", edit: "Editar" },
    pt: { setup: "Estantes e ordem", edit: "Editar" },
  } as const;
  await seed(page);
  for (const locale of ["en", "es", "pt"] as const) {
    await page.context().addCookies([{ name: "locale", value: locale, url: "http://localhost:3000" }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app");
    await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
    const fits = async (where: string) => {
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 740 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${locale} ${where} at ${width} px` }).toBeLessThanOrEqual(width);
      }
    };
    await fits("map");
    // Shelves & order with a shelf open: the builder's selects and the simulator's, the widest in Spanish.
    await page.getByRole("button", { name: words[locale].setup }).first().click();
    await page.getByRole("button", { name: words[locale].edit, exact: true }).first().click();
    await expect(page.locator("#simulator-heading")).toBeAttached();
    await fits("Shelves & order");
  }
});

test("on a short phone screen, search results fit the room under the field, attribution included", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Phones.");
  // Little room under the search, as with the keyboard up.
  await page.setViewportSize({ width: 390, height: 520 });
  await seed(page);
  const field = page.getByRole("combobox", { name: "Search for an artist or a title in your collection" });
  await field.fill("fito");
  const list = page.getByRole("listbox", { name: "Search results" });
  await expect(list.getByRole("option").first()).toBeVisible();
  // The field came up to the top of the screen, and the list ends above the bottom, with the attribution in view.
  await expect.poll(async () => (await field.boundingBox())!.y).toBeLessThan(40);
  await expect(list.locator("xpath=..").getByRole("link", { name: "Data provided by Discogs" })).toBeInViewport();
  const dropdown = (await list.locator("xpath=..").boundingBox())!;
  expect(dropdown.y + dropdown.height).toBeLessThanOrEqual(520);
});
