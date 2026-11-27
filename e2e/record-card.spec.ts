import type { Locator, Page } from "@playwright/test";
import { expect, recordCard, test } from "./fixtures";

/**
 * The record card and temporary locations, on a shelf seeded in this browser
 * (no server, no Discogs): one LP shelf, Bench, with two compartments for 20,
 * holding 16 records in sort order. Tracklists are answered here.
 */

const ARTISTS: Array<[artist: string, count: number]> = [
  ["Abba", 1],
  ["Bjork", 1],
  ["Cerati", 1],
  ["Charly García", 3],
  ["Divididos", 1],
  ["Fito Páez", 4],
  ["Mana", 1],
  ["Queen", 1],
  ["Soda Stereo", 2],
  ["Zoe", 1],
];

function stored(artist: string, title: string, i: number) {
  return {
    id: `c${i}`,
    discogs_release_id: 600_000 + i,
    discogs_instance_id: 610_000 + i,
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
    discogs_url: `https://www.discogs.com/release/${600_000 + i}`,
    date_added: null,
    origin: "import",
  };
}

/** Saves the collection and Bench, 8 records in each compartment (sort order: artist, then title), then opens the map. */
async function seed(page: Page, { locale = "en" }: { locale?: string } = {}) {
  const list = ARTISTS.flatMap(([artist, count]) => Array.from({ length: count }, (_, n) => [artist, `${artist} ${n + 1}`] as const));
  const records = list.map(([artist, title], i) => stored(artist, title, i));
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: {
      furniture: [{ key: "f0", name: "Bench", template: "custom", media: "lp", rows: 1, cols: 2, traversal: "rows", defaultCapacity: 20, sortIndex: 0, compartments: [] }],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 },
    },
    placement: records.map((r, i) => [r.id, `0:0:${i < 8 ? 0 : 1}`]),
    events: [],
    locations: [],
  };
  await page.context().addCookies([{ name: "locale", value: locale, url: "http://localhost:3000" }]);
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
}

/** Answers the tracklist route with `tracks` tracks and counts the requests per release. */
async function tracklists(page: Page, tracks = 12) {
  const calls: number[] = [];
  const items = Array.from({ length: tracks }, (_, i) => ({ kind: "track", position: `A${i + 1}`, title: `Song ${i + 1}`, duration: "3:00" }));
  await page.route(/\/api\/discogs\/release\/\d+$/, (route) => {
    calls.push(Number(new URL(route.request().url()).pathname.split("/").pop()));
    return route.fulfill({ json: { tracklist: [{ side: null, items }], fetchedAt: new Date().toISOString() } });
  });
  return calls;
}

async function open(page: Page) {
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
}

/** Picks the first search result for `query`. */
async function pick(page: Page, label: string, query: string) {
  await page.getByLabel(label).fill(query);
  await page.getByRole("listbox").getByRole("option").first().click();
  await expect(recordCard(page)).toBeVisible();
}

/** With Playwright answering routes, Next's dev badge can cover the bottom-left of a phone sheet: buttons are pressed with the keyboard. */
const press = (button: Locator) => button.press("Enter");

/** On phones the card is a sheet over the page: closed to reach the header or the map. */
async function closeSheet(page: Page, close = "Close") {
  const sheet = page.getByRole("dialog");
  if (await sheet.count()) await press(sheet.getByRole("button", { name: close }).first());
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("a suggested place reads in the user's language, and the card says where the record goes back", async ({ page }) => {
  await seed(page, { locale: "es" });
  await tracklists(page);
  await open(page);
  await pick(page, "Busca un artista o un título en tu colección", "abba");
  const card = recordCard(page);
  await press(card.getByRole("button", { name: "Sacarlo…" }));
  await press(card.getByRole("button", { name: "Bolso de DJ" }));
  await expect(card.getByText("Fuera de la repisa: Bolso de DJ.")).toBeVisible();
  // The place is named: at the shelf, "the compartment above" read as one row up.
  await expect(card.getByText("Su lugar queda reservado. Cuando vuelva, ponlo en Bench, columna 1, entre los discos de cada lado.")).toBeVisible();
  await expect(page.getByText("Lo sacaste: Bolso de DJ. Su lugar en la repisa queda reservado.")).toBeAttached();

  // In English, the same place is "Gig bag" everywhere: the panel, the search, the card, and the chooser (once).
  await closeSheet(page, "Cerrar");
  await page.getByLabel("Idioma").selectOption("en");
  await expect(page.getByText("1 record taken out")).toBeVisible();
  await expect(page.getByRole("region", { name: "Gig bag" })).toBeVisible();
  await page.getByLabel("Search for an artist or a title in your collection").fill("abba");
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("Gig bag. Its spot: Bench, column 1");
  await page.getByRole("listbox").getByRole("option").first().click();
  await expect(card.getByText("Out of the shelf: Gig bag.")).toBeVisible();
  await expect(card.getByText("Its spot stays reserved. When it comes back, put it in Bench, column 1, between the records on each side.")).toBeVisible();
  await closeSheet(page);
  await pick(page, "Search for an artist or a title in your collection", "bjork");
  await press(card.getByRole("button", { name: "Take it out…" }));
  await expect(card.getByRole("button", { name: "Gig bag" })).toHaveCount(1);
  await press(card.getByRole("button", { name: "Gig bag" }));
  await expect(card.getByText("Out of the shelf: Gig bag.")).toBeVisible();
  // Both went to the same place: one group of two, not a second "Gig bag".
  await closeSheet(page);
  await expect(page.getByText("2 records taken out")).toBeVisible();
  await expect(page.getByRole("region", { name: "Gig bag" })).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Gig bag" }).getByRole("listitem")).toHaveCount(2);
});
