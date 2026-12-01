import type { Page } from "@playwright/test";
import { expect, recordCard, test } from "./fixtures";

/**
 * The collection search and the brass rail, on shelves seeded in this browser
 * (no server, no Discogs): 60 records by one artist, more than the search
 * lists, and 20 artists with one record each, too narrow on the rail to name
 * one by one.
 */

const OTHERS = [
  "Abba", "Bjork", "Cerati", "Divididos", "Enanitos Verdes", "Hermetica", "Illya Kuryaki", "Jaguares", "Kevin Johansen", "La Renga",
  "Mana", "Nirvana", "Oasis", "Patricio Rey", "Queen", "Radiohead", "Soda Stereo", "Toto", "Vilma Palma", "Zoe",
];

type Seeded = { artist: string; title: string; genre?: string; cd?: boolean };

/** A stored record as the browser demo keeps it. */
function stored({ artist, title, genre = "Rock", cd = false }: Seeded, i: number) {
  return {
    id: `s${i}`,
    discogs_release_id: 700_000 + i,
    discogs_instance_id: 800_000 + i,
    artist,
    title,
    year: 1990,
    label: "Sello",
    genre,
    styles: [],
    format_name: cd ? "CD" : "Vinyl",
    format_qty: 1,
    format_descriptions: cd ? ["Album"] : ["LP", "Album"],
    media: cd ? "cd" : "vinyl",
    size_inches: cd ? null : 12,
    format_group: cd ? "cd" : "lp",
    cover_url: null,
    thumb_url: null,
    discogs_url: `https://www.discogs.com/release/${700_000 + i}`,
    date_added: null,
    origin: "import",
  };
}

/** Saves a collection, its one LP shelf (Bench), and where each record is, then opens the map. */
async function seedShelf(page: Page, records: Array<ReturnType<typeof stored>>, bench: Record<string, unknown>, placement: Array<[string, string]>) {
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: {
      furniture: [{ key: "f0", name: "Bench", template: "custom", media: "lp", traversal: "rows", sortIndex: 0, compartments: [], ...bench }],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 },
    },
    placement,
    events: [],
    locations: [],
  };
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
  // Record cards ask Discogs for the tracklist: an empty one.
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
}

/** Bench, 4 rows of 3 compartments, with the 80 records spread over them in sort order (artist, then title). */
async function seed(page: Page) {
  const list: Seeded[] = [
    ...Array.from({ length: 60 }, (_, i) => ({ artist: "Fito Páez", title: `Disco ${String(i + 1).padStart(2, "0")}` })),
    ...OTHERS.map((artist) => ({ artist, title: `Lo mejor de ${artist}` })),
  ];
  const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  list.sort((a, b) => collator.compare(a.artist, b.artist) || collator.compare(a.title, b.title));
  const records = list.map(stored);
  // 7 in each of the first eight compartments, 6 in the last four.
  const placement = records.map((r, i): [string, string] => {
    const slot = i < 56 ? Math.floor(i / 7) : 8 + Math.floor((i - 56) / 6);
    return [r.id, `0:${Math.floor(slot / 3)}:${slot % 3}`];
  });
  await seedShelf(page, records, { rows: 4, cols: 3, defaultCapacity: 20 }, placement);
}

const searchField = (page: Page) => page.getByLabel("Search for an artist or a title in your collection");
const results = (page: Page) => page.getByRole("listbox", { name: "Search results" });

test("search lists every match in shelf order, says when it shows only some, and closes when you leave it", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page);
  const search = searchField(page);
  const list = results(page);

  await search.fill("fito");
  // 50 of the 60, read left to right as on the shelf, and how to reach the rest.
  await expect(list.getByRole("option")).toHaveCount(50);
  await expect(list.getByRole("option").nth(0)).toContainText("Disco 01");
  await expect(list.getByRole("option").nth(1)).toContainText("Disco 02");
  await expect(list.getByRole("option").nth(49)).toContainText("Disco 50");
  const dropdown = list.locator("xpath=..");
  await expect(dropdown.getByText("Showing 50 of 60. Type more of the name or title to narrow it down.", { exact: true })).toBeVisible();
  // Covers, artists, and titles are Discogs data: attributed right under them.
  await expect(dropdown.getByRole("link", { name: "Data provided by Discogs" })).toBeVisible();
  // Screen readers hear the count once typing pauses.
  await expect(page.getByRole("status").filter({ hasText: "Showing 50 of 60." })).toHaveCount(1);
  // Left-aligned also on phones, and the place isn't cut.
  await expect(list).toHaveCSS("text-align", "left");
  // Its shadow falls down onto the page, never up over the field being typed in (each shadow's vertical offset).
  const shadowY = await dropdown.evaluate((el) => [...getComputedStyle(el).boxShadow.matchAll(/\)\s+(-?[\d.]+)px\s+(-?[\d.]+)px/g)].map((m) => Number(m[2])));
  expect(shadowY.length).toBeGreaterThan(0);
  expect(Math.min(...shadowY)).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: `test-results/search-more-${testInfo.project.name}.png` });

  // The arrow keys move through the results, and the active one stays in view.
  for (let i = 0; i < 30; i++) await search.press("ArrowDown");
  await expect(search).toHaveAttribute("aria-activedescendant", /-opt-30$/);
  const active = list.getByRole("option", { selected: true });
  await expect(active).toContainText("Disco 31");
  await expect(active).toBeInViewport();
  const [optionBox, listBox] = [(await active.boundingBox())!, (await list.boundingBox())!];
  expect(optionBox.y).toBeGreaterThanOrEqual(listBox.y - 1);
  expect(optionBox.y + optionBox.height).toBeLessThanOrEqual(listBox.y + listBox.height + 1);

  // Escape closes the list and keeps the text; a second Escape clears it.
  await search.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(search).toHaveValue("fito");
  await search.press("Escape");
  await expect(search).toHaveValue("");

  // Nothing matches: said, and read out.
  await search.fill("xyzzy");
  await expect(page.getByText("No records match “xyzzy”.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "No records match “xyzzy”." })).toHaveCount(1);

  // Leaving the search closes the list: a tap elsewhere on a phone, Tab past it on a computer.
  await search.fill("fito");
  await expect(list).toBeVisible();
  if (testInfo.project.name === "mobile") {
    await page.getByRole("button", { name: "Map", exact: true }).tap();
  } else {
    await search.press("Tab");
    await expect(page.getByRole("link", { name: "Data provided by Discogs" }).first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "+ Add a new record" })).toBeFocused();
  }
  await expect(list).toHaveCount(0);
  // Back in the field, the list is there again.
  await search.click();
  await expect(list.getByRole("option")).toHaveCount(50);
});

test("a pick made with the keyboard takes focus to the record card; Escape goes back to the search, and closing on a phone to the compartment", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page);
  const search = searchField(page);
  await search.fill("disco 07");
  await search.press("Enter");
  const heading = recordCard(page).locator("[data-card-heading]");
  await expect(heading).toBeFocused();
  await expect(heading).toHaveText("Bench, row 1, column 2");
  await expect(recordCard(page).getByRole("heading", { name: "Disco 07" })).toBeVisible();
  if (testInfo.project.name === "desktop") {
    // Said once, not the whole card: the heading that takes focus says the place, then the record and where it stands.
    // The live line stays quiet, since it would say the same again.
    await expect(heading).toHaveAccessibleDescription(/^Disco 07 Record 5 of 7, about \d+% in from the left$/);
    await expect(page.getByRole("status").filter({ hasText: "Disco 07: Bench, row 1, column 2, record 5 of 7" })).toHaveCount(0);
    await expect(page.locator("aside[aria-live]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    // Picked with the mouse, focus stays in the search: the live line says it.
    await search.fill("disco 07");
    await page.getByRole("listbox").getByRole("option").first().click();
    await expect(page.getByRole("status").filter({ hasText: "Disco 07: Bench, row 1, column 2, record 5 of 7" })).toHaveCount(1);
  } else {
    // On a phone the card is a sheet: closing it leaves focus on the record's compartment, outlined and in view,
    // rather than on the search, where it would open the keyboard over the shelf.
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();
    await expect(page.locator(":focus")).toHaveAttribute("aria-label", /^row 1, column 2: .* Open the compartment$/);
    await expect(page.locator('[data-map] [data-found="true"]')).toBeInViewport();
  }
});

test("a neighbor picked with the keyboard takes focus to its card, and Shift+Tab from a card's heading stays in its sheet", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page);
  const search = searchField(page);
  await search.fill("disco 07");
  await search.press("Enter");
  const card = recordCard(page);
  const heading = card.locator("[data-card-heading]");
  await expect(heading).toBeFocused();
  const inSheet = () => page.evaluate(() => !!document.activeElement?.closest("[data-sheet]"));
  if (testInfo.project.name === "mobile") {
    // The heading comes before the sheet's first button: going back from it wraps to the end, inside the sheet.
    await page.keyboard.press("Shift+Tab");
    expect(await inSheet()).toBe(true);
    await expect(heading).not.toBeFocused();
    await page.keyboard.press("Tab");
    await expect(card.getByRole("button", { name: "Close" })).toBeFocused();
  }

  // The button pressed goes with the card: focus goes to the new card's heading, not to the page.
  await card.getByRole("button", { name: /Just to the right/ }).press("Enter");
  await expect(card.getByRole("heading", { name: "Disco 08" })).toBeVisible();
  await expect(heading).toBeFocused();
  if (testInfo.project.name === "mobile") {
    await page.keyboard.press("Shift+Tab");
    expect(await inSheet()).toBe(true);
  }
});

test("the rail names every button, is one tab stop, and its marker previews with the arrow keys", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page);
  const rail = page.locator('[data-map] nav[data-tour="rail"]');
  const buttons = rail.getByRole("toolbar").getByRole("button");

  // Narrow letters are merged into ranges: no blank segment, none thinner than a fingertip.
  const sizes = await buttons.evaluateAll((els) => els.map((el) => ({ text: el.textContent?.trim() ?? "", width: el.getBoundingClientRect().width })));
  expect(sizes.length).toBeLessThan(21);
  for (const { text, width } of sizes) {
    expect(text).not.toBe("");
    expect(width).toBeGreaterThanOrEqual(23.5);
  }
  expect(sizes.some(({ text }) => /^.–.$/.test(text))).toBe(true);
  await expect(buttons.and(page.locator('[tabindex="0"]'))).toHaveCount(1);
  // Named once, on the landmark, in words that suit a guest too; each tooltip says what the button's name says.
  await expect(rail).toHaveAttribute("aria-label", /^The LPs from . to .$/);
  await expect(rail.getByRole("toolbar")).not.toHaveAttribute("aria-label", /./);
  for (const button of await buttons.all()) expect(await button.getAttribute("title")).toBe(await button.getAttribute("aria-label"));
  await page.screenshot({ path: `test-results/rail-ranges-${testInfo.project.name}.png` });

  // The arrow keys move along the rail; Enter jumps, and focus goes to the compartment where it starts.
  await buttons.first().focus();
  await page.keyboard.press("End");
  await expect(buttons.last()).toBeFocused();
  await expect(buttons.last()).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest("[data-map] [data-slot]"))).toBe(true);
  await expect(page.locator(":focus")).toHaveAttribute("aria-label", /^row \d, column \d: .* Open the compartment$/);

  // Nothing found yet: the marker waits, in brass, at the start of the rail.
  const marker = page.locator("[data-map] [data-rail-marker]");
  await expect(marker).toHaveAttribute("data-rail-marker", "parked");
  const hit = (await marker.boundingBox())!;
  expect(hit.width).toBeGreaterThanOrEqual(44);
  expect(hit.height).toBeGreaterThanOrEqual(44);

  // The arrow keys only preview: the record is named, nothing opens, focus stays.
  await marker.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(marker).toHaveAttribute("aria-valuenow", "4");
  await expect(marker).toHaveAttribute("aria-valuetext", "Divididos, Lo mejor de Divididos");
  await expect(marker).toBeFocused();
  await expect(recordCard(page)).toHaveCount(0);
  await expect(page.getByText("Divididos, Lo mejor de Divididos", { exact: true })).toBeVisible();
  // Escape puts it back.
  await page.keyboard.press("Escape");
  await expect(marker).toHaveAttribute("aria-valuenow", "1");

  // Enter picks the record the marker is on.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(recordCard(page).getByRole("heading", { name: "Lo mejor de Bjork" })).toBeVisible();
  await expect(marker).toHaveAttribute("data-rail-marker", "found");
});

test("from 900 px up, the rail stays on screen while its shelves scroll, so the marker is seen moving", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Phones keep the rail where it is.");
  test.setTimeout(120_000);
  await seed(page);
  await searchField(page).fill("zoe");
  await results(page).getByRole("option").first().click();
  await expect(recordCard(page).getByRole("heading", { name: "Lo mejor de Zoe" })).toBeVisible();
  // The last compartment is centered: the page scrolled past the rail, which stayed at the top.
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  const rail = page.locator('[data-map] nav[data-tour="rail"]');
  await expect.poll(async () => (await rail.boundingBox())!.y).toBeLessThan(20);
  await expect(page.locator('[data-map] [data-rail-marker="found"]')).toBeInViewport();
  await expect(page.locator('[data-map] [data-found="true"]')).toBeInViewport();
});

test("a record off the map says why in the search and in its card, as the map's banners do", async ({ page }) => {
  test.setTimeout(120_000);
  // Bench holds only jazz, three records at most. A fourth jazz record has no room, a rock record no shelf of its own, and a CD no CD shelf.
  const records = [
    { artist: "Bill Evans", title: "Waltz For Debby", genre: "Jazz" },
    { artist: "John Coltrane", title: "Blue Train", genre: "Jazz" },
    { artist: "Miles Davis", title: "Kind Of Blue", genre: "Jazz" },
    { artist: "Wayne Shorter", title: "Speak No Evil", genre: "Jazz" },
    { artist: "Soda Stereo", title: "Signos", genre: "Rock" },
    { artist: "Charly Garcia", title: "Clics Modernos", cd: true },
  ].map(stored);
  await seedShelf(page, records, { rows: 1, cols: 1, defaultCapacity: 3, section: "genre:Jazz" }, [
    ["s0", "0:0:0"],
    ["s1", "0:0:0"],
    ["s2", "0:0:0"],
  ]);
  const search = searchField(page);
  const where = async (query: string) => {
    await search.fill(query);
    return results(page).getByRole("option").first();
  };
  await expect(await where("signos")).toContainText("Off the map: no shelf for records outside Jazz");
  await expect(await where("speak no evil")).toContainText("Not on the shelf: it doesn't fit");
  await expect(await where("clics modernos")).toContainText("Off the map until you add a CD shelf");

  await (await where("signos")).click();
  const card = recordCard(page);
  await expect(card.locator("header")).toContainText("Not on the map");
  await expect(card.locator("header")).toContainText("No shelf holds LPs outside Jazz. Set the section of one LP shelf to “Everything else”.");
});

