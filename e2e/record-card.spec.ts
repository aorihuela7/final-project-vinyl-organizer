import type { Locator, Page } from "@playwright/test";
import { expect, locatorMiss, recordCard, test } from "./fixtures";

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

/** A title long enough to need four lines under a neighbor's cover on a phone. */
const LONG_TITLE = "Fito Páez 4: Standing On The Shoulder Of Giants, The Deluxe Edition";

/** Saves the collection and Bench, 8 records in each compartment (sort order: artist, then title), then opens the map. */
async function seed(
  page: Page,
  { locale = "en", artists = ARTISTS, out = [] }: { locale?: string; artists?: typeof ARTISTS; out?: Array<[record: number, place: string]> } = {},
) {
  const list = artists.flatMap(([artist, count]) =>
    Array.from({ length: count }, (_, n): [string, string] => {
      const title = `${artist} ${n + 1}`;
      return [artist, title === "Fito Páez 4" ? LONG_TITLE : title];
    }),
  );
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
    locations: out.map(([, name], i) => ({ id: `loc-${i}`, name })),
  };
  // Records already taken out, each to its own place.
  out.forEach(([index], i) => Object.assign(records[index]!, { temp_location_id: `loc-${i}`, taken_out_at: new Date().toISOString() }));
  await page.context().addCookies([{ name: "locale", value: locale, url: "http://localhost:3000" }]);
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
}

/**
 * Answers the tracklist route with `tracks` tracks and lists the releases asked for; busy() makes the next answer
 * "too many" (this visitor's limit), or Discogs' own limit with "discogs". `serverNow`: the server's clock, which says
 * when Discogs sent each tracklist.
 */
async function tracklists(page: Page, tracks = 12, serverNow = () => Date.now()) {
  const calls: number[] = [];
  const busy: Array<"route" | "discogs"> = [];
  const items = Array.from({ length: tracks }, (_, i) => ({ kind: "track", position: `A${i + 1}`, title: `Song ${i + 1}`, duration: "3:00" }));
  await page.route(/\/api\/discogs\/release\/\d+$/, (route) => {
    calls.push(Number(new URL(route.request().url()).pathname.split("/").pop()));
    const refused = busy.shift();
    if (refused === "route") return route.fulfill({ status: 429, json: { code: "too_many", retryAfterMs: 1500 } });
    if (refused === "discogs") return route.fulfill({ status: 503, json: { code: "discogs_busy", retryAfterMs: 1500 } });
    return route.fulfill({ json: { tracklist: [{ side: null, items }], fetchedAt: new Date(serverNow()).toISOString() } });
  });
  return { calls, busy: (who: "route" | "discogs" = "route") => void busy.push(who) };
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

test("the actions come before the tracklist, and taking out and putting back answer where they were pressed", async ({ page }) => {
  await seed(page);
  await tracklists(page, 18);
  await open(page);
  await pick(page, "Search for an artist or a title in your collection", "fito páez 2");
  const card = recordCard(page);
  await expect(card.getByText("Song 18")).toBeVisible();
  // Above the tracklist: the Discogs link and the actions, right after the records on each side.
  const takeOut = card.getByRole("button", { name: "Take it out…" });
  const tracklist = card.getByRole("heading", { name: "Tracklist" });
  expect((await takeOut.boundingBox())!.y).toBeLessThan((await tracklist.boundingBox())!.y);
  expect((await card.getByRole("link", { name: "Data provided by Discogs" }).boundingBox())!.y).toBeLessThan((await tracklist.boundingBox())!.y);

  // Neighbor captions: at most two lines of title, and the positions line up across the five columns.
  const long = card.getByText(LONG_TITLE);
  const lineHeight = await long.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  expect((await long.boundingBox())!.height).toBeLessThanOrEqual(lineHeight * 2 + 1);
  const thisOne = (await card.getByText("This one", { exact: true }).boundingBox())!.y;
  expect(Math.abs((await card.getByText("Two to the right", { exact: true }).boundingBox())!.y - thisOne)).toBeLessThan(1);
  expect(Math.abs((await card.getByText("Just to the left", { exact: true }).boundingBox())!.y - thisOne)).toBeLessThan(1);

  // The places open right under the actions, with focus on the first one; Cancel gives focus back to the button.
  await press(takeOut);
  await expect(card.getByRole("button", { name: "Next to the turntable" })).toBeFocused();
  await press(card.getByRole("button", { name: "Cancel" }));
  await expect(takeOut).toBeFocused();
  await press(takeOut);
  await expect(card.getByRole("button", { name: "Next to the turntable" })).toBeFocused();
  await expect(card.getByRole("button", { name: "Next to the turntable" })).toBeInViewport();
  // After a choice, the card says so where the choice was made.
  await press(card.getByRole("button", { name: "Gig bag" }));
  const out = card.locator("[data-out-banner]");
  await expect(out).toHaveText("Out of the shelf: Gig bag.Its spot stays reserved. When it comes back, put it in Bench, column 2, between the records on each side.");
  await expect(out).toBeFocused();
  await expect(out).toBeInViewport();
  // Put back from the card: said in the card too (on phones the sheet stays open), not only in the notice at the top.
  await press(card.getByRole("button", { name: "Put it back" }));
  const back = card.getByText("Back on the shelf: Bench, column 2.");
  await expect(back).toBeFocused();
  await expect(back).toBeInViewport();
  await expect(page.getByText("Back on the shelf. Its spot is highlighted on the map.")).toBeAttached();
  await expect(card.getByRole("button", { name: "Take it out…" })).toBeVisible();
});

test("putting a record back from the list of records taken out answers in its row", async ({ page }) => {
  await seed(page);
  await tracklists(page);
  await open(page);
  for (const query of ["abba", "zoe"]) {
    await pick(page, "Search for an artist or a title in your collection", query);
    await press(recordCard(page).getByRole("button", { name: "Take it out…" }));
    await press(recordCard(page).getByRole("button", { name: query === "abba" ? "Gig bag" : "On display" }));
    await expect(recordCard(page).getByText(/^Out of the shelf: /)).toBeVisible();
    await closeSheet(page);
  }
  const panel = page.locator("details");
  await expect(panel.getByText("2 records taken out")).toBeVisible();
  await press(panel.getByRole("region", { name: "Gig bag" }).getByRole("button", { name: "Put it back" }));
  // The row stays, saying where the record goes, and the page doesn't jump away from it.
  const row = panel.getByText("Back on the shelf: Bench, column 1.");
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
  await expect(page.getByText("1 record taken out")).toBeVisible();
  await press(panel.getByRole("region", { name: "On display" }).getByRole("button", { name: "Put it back" }));
  await expect(page.getByText("Every record is back on the shelf")).toBeVisible();
  await expect(panel.getByText("Back on the shelf: Bench, column 2.")).toBeFocused();
});

test("on a shared shelf, a record that's out says only where it goes back", async ({ page }) => {
  // What the shared_shelf() database function answers for a guest link: Bench with the same records, Abba out in the gig bag.
  const records = ARTISTS.flatMap(([artist, count]) => Array.from({ length: count }, (_, n) => `${artist} ${n + 1}`).map((title) => [artist, title] as const)).map(
    ([artist, title], i) => stored(artist, title, i),
  );
  Object.assign(records[0]!, { temp_location_id: "loc-0", taken_out_at: new Date().toISOString() });
  const shelf = {
    stale: false,
    last_synced_at: new Date().toISOString(),
    settings: { sort_levels: ["artist"], ignore_articles: false, slack_pct: 10, thickness_by_format: false },
    furniture: [{ id: "f0", name: "Bench", template: "custom", media: "vinyl", rows: 1, cols: 2, traversal: "rows", default_capacity: 20, sort_index: 0, section: null, compartments: [] }],
    placements: records.map((r, i) => [r.id, `0:0:${i < 8 ? 0 : 1}`]),
    records,
    locations: [{ id: "loc-0", name: "Gig bag" }],
  };
  await page.route("**/rest/v1/rpc/shared_shelf", (route) =>
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(shelf) }),
  );
  await tracklists(page);
  await page.goto("/s/e2eGuestOutLinkToken0001");
  await pick(page, "Search for an artist or a title on this shelf", "abba");
  const out = recordCard(page).locator("[data-out-banner]");
  // A guest can't put it back: no reserved spot to explain, no "Put it back", just where it goes.
  await expect(out).toHaveText("Out of the shelf: Gig bag.It goes back in Bench, column 1.");
  await expect(recordCard(page).getByRole("button", { name: "Put it back" })).toHaveCount(0);
});

test("tracklists: only where the card stays, once per record, and a busy minute tries again by itself", async ({ page }) => {
  await seed(page);
  const { calls, busy } = await tracklists(page);
  await open(page);
  const label = "Search for an artist or a title in your collection";
  await pick(page, label, "abba");
  const card = recordCard(page);
  await expect(card.getByText("Song 1", { exact: true })).toBeVisible();
  expect(calls).toEqual([600_000]);

  // Walking right along the shelf, a record every 60 ms: the records passed ask for nothing.
  await page.evaluate(async () => {
    for (let i = 0; i < 4; i++) {
      document.querySelector<HTMLButtonElement>("[data-record-card] ol li:nth-child(4) button")!.click();
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  });
  await expect(card.getByRole("heading", { name: "Charly García 2", exact: true })).toBeVisible();
  await expect(card.getByText("Song 1", { exact: true })).toBeVisible();
  expect(calls).toEqual([600_000, 600_004]);

  // Back to one seen before: shown at once, without asking again.
  await closeSheet(page);
  await pick(page, label, "abba");
  await expect(card.getByText("Song 1", { exact: true })).toBeVisible();
  await page.waitForTimeout(700);
  expect(calls).toEqual([600_000, 600_004]);

  // Too many in a minute: said in the card, then it loads by itself.
  busy();
  await closeSheet(page);
  await pick(page, label, "queen");
  await expect(card.getByText("Too many tracklists in a minute; this one loads in a few seconds.")).toBeVisible();
  await expect(card.getByText("Song 1", { exact: true })).toBeVisible();
  await expect(card.getByText("Too many tracklists in a minute; this one loads in a few seconds.")).toHaveCount(0);
  expect(calls).toEqual([600_000, 600_004, 600_012, 600_012]);

  // Discogs' own limit, as the route now tells it apart from Discogs being down: the same wait, then it loads.
  busy("discogs");
  await closeSheet(page);
  await pick(page, label, "zoe");
  await expect(card.getByText("Too many tracklists in a minute; this one loads in a few seconds.")).toBeVisible();
  await expect(card.getByText("Song 1", { exact: true })).toBeVisible();
  expect(calls).toEqual([600_000, 600_004, 600_012, 600_012, 600_015, 600_015]);
});

test("a tracklist on screen goes six hours after Discogs sent it, even when the computer slept meanwhile", async ({ page }) => {
  const HOURS = 60 * 60 * 1000;
  await page.clock.install();
  await seed(page);
  // The server's clock moves with the page's (the computer that slept is the visitor's, not the server).
  let slept = 0;
  const { calls } = await tracklists(page, 12, () => Date.now() + slept);
  // The jump in time also asks for the demo again: it answers busy, so the seeded shelf stays.
  await page.route("**/api/demo", (route) => route.fulfill({ status: 503, json: { code: "discogs_busy", retryAfterMs: 60_000 } }));
  await open(page);
  await pick(page, "Search for an artist or a title in your collection", "abba");
  const card = recordCard(page);
  await expect(card.getByText("Song 1", { exact: true })).toBeVisible();
  expect(calls).toEqual([600_000]);

  // The laptop sleeps for six hours and a minute: its clock jumps, but no timer fires. Back in view, the tracklist
  // is asked for again instead of staying on screen until its timer catches up.
  slept = 6 * HOURS + 60_000;
  await page.clock.setSystemTime(new Date(Date.now() + slept));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => calls.length).toBe(2);
  expect(calls).toEqual([600_000, 600_000]);
  await expect(card.getByText("Song 1", { exact: true })).toBeVisible();

  // One already six hours old when it arrives (the server's copy aged on its way): not shown, with Try again.
  slept -= 6 * HOURS + 5 * 60_000;
  await closeSheet(page);
  await pick(page, "Search for an artist or a title in your collection", "bjork");
  await expect(card.getByText("Couldn't load the tracklist.")).toBeVisible();
  await expect(card.getByText("Song 1", { exact: true })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("before a record is chosen, it offers the artists with the most records and a random one", async ({ page }, testInfo) => {
  await seed(page);
  await tracklists(page);
  await open(page);
  // On larger screens in the empty card; on phones (no empty card) under the search.
  const where = testInfo.project.name === "desktop" ? page.locator("article").filter({ hasText: "Find a record" }) : page.locator("[data-tour=search]");
  const tryRow = where.getByRole("group", { name: "Try:" });
  await expect(tryRow.getByRole("button")).toHaveText(["Fito Páez", "Charly García", "Soda Stereo", "Show me a random record"]);
  await expect(where.getByRole("link", { name: "Data provided by Discogs" })).toBeVisible();

  // An artist opens where it starts on the shelf, as a search would.
  await press(tryRow.getByRole("button", { name: "Fito Páez" }));
  const card = recordCard(page);
  await expect(card.getByRole("heading", { name: "Fito Páez 1", exact: true })).toBeVisible();
  // Pressed with the keyboard: focus goes to the card, as after a search with Enter.
  if (testInfo.project.name === "desktop") await expect(card.locator("[data-card-heading]")).toBeFocused();
  await closeSheet(page);
  // Something is chosen: no more suggestions under the search.
  await expect(page.locator("[data-tour=search]").getByRole("group", { name: "Try:" })).toHaveCount(0);

  // A random record, after a reload (nothing chosen again).
  await page.reload();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await press(tryRow.getByRole("button", { name: "Show me a random record" }));
  await expect(card.getByText(/^Record \d+ of 8, about \d+% in from the left$/)).toBeVisible();
});

test("an empty shelf offers nothing to try", async ({ page }) => {
  await seed(page, { artists: [] });
  await open(page);
  await expect(page.getByText("Try:")).toHaveCount(0);
});

test("the position in a compartment with room matches its drawing", async ({ page }) => {
  await seed(page);
  await tracklists(page);
  await open(page);
  // The last of 8 in a compartment for 20 is drawn 7.5 places of 20 in: 38%, not 94%.
  await page.getByLabel("Search for an artist or a title in your collection").fill("zoe");
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("Bench, column 2, about 38% in from the left");
  await page.getByRole("listbox").getByRole("option").first().click();
  await expect(recordCard(page).getByText("Record 8 of 8, about 38% in from the left")).toBeVisible();
});

test("the locator points at the record itself in the card's drawing, also first in its compartment", async ({ page }) => {
  await seed(page);
  await tracklists(page);
  await open(page);
  // Abba sorts first: the end of the compartment, where a drawing narrower than its frame misses most.
  await pick(page, "Search for an artist or a title in your collection", "abba");
  const card = recordCard(page);
  await expect(card.getByText("Record 1 of 8", { exact: false })).toBeVisible();
  const miss = await locatorMiss(card.getByRole("img", { name: /^The compartment, with this record highlighted/ }));
  expect(miss.marker).toBeLessThan(1);
  expect(miss.tick).toBeLessThan(1);
});

test("a place picked in two languages is one place", async ({ page }) => {
  // Picked as "Bolso de las fechas" (the Spanish name before it changed) and as "Gig bag".
  await seed(page, { out: [[0, "Bolso de las fechas"], [1, "Gig bag"]] });
  await tracklists(page);
  await open(page);
  await expect(page.getByText("2 records taken out")).toBeVisible();
  await expect(page.getByRole("region", { name: "Gig bag" })).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Gig bag" }).getByRole("listitem")).toHaveCount(2);
});

test("a long place name wraps in its choice instead of widening the card", async ({ page }) => {
  // Almost the 60 characters a place's name can have.
  const place = "Record box borrowed by my brother at his downtown apartment";
  await seed(page, { out: [[0, place]] });
  await tracklists(page);
  await open(page);
  await pick(page, "Search for an artist or a title in your collection", "bjork");
  const card = recordCard(page);
  await press(card.getByRole("button", { name: "Take it out…" }));
  const choice = card.getByRole("button", { name: place });
  await expect(choice).toBeVisible();
  const box = (await choice.boundingBox())!;
  const cardBox = (await card.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});
