import type { Locator, Page, Route } from "@playwright/test";
import { clerk } from "@clerk/testing/playwright";
import { ensureTestUser } from "../scripts/lib/clerk-test";
import { expect, test } from "./fixtures";

/**
 * Saving the shelves signed in when the connection lets the app down: a save
 * that lands on the server while its answer never reaches the browser, trying
 * again after one, and the Undo of a recompute. Then a recompute in the browser
 * demo, whose Undo must never reach the account signed in afterwards.
 * Playwright answers for Discogs when records are added; starting from scratch
 * is the only real import.
 */

const release = (id: number, artist: string, title: string) => ({
  discogs_release_id: id,
  discogs_instance_id: null,
  artist,
  title,
  year: 1959,
  label: "Blue Note",
  genre: "Jazz",
  styles: [],
  format_name: "Vinyl",
  format_qty: 1,
  format_descriptions: ["LP", "Album"],
  media: "vinyl",
  size_inches: 12,
  format_group: "lp",
  cover_url: null,
  thumb_url: null,
  discogs_url: `https://www.discogs.com/release/${id}`,
  date_added: null,
});
const releases = [release(930_001, "John Coltrane", "Blue Train"), release(930_002, "Miles Davis", "Kind Of Blue"), release(930_003, "Bill Evans", "Portrait In Jazz")];

async function answerForDiscogs(page: Page) {
  await page.route("**/api/discogs/search**", (route) => route.fulfill({ json: { results: releases.map((r) => ({ ...r, country: "US", catno: null })), fetchedAt: new Date().toISOString() } }));
  await page.route(/\/api\/discogs\/release\?id=/, (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("id"));
    return route.fulfill({ json: { record: releases.find((r) => r.discogs_release_id === id), fetchedAt: new Date().toISOString() } });
  });
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));
}

/** Presses a button with the keyboard (on phones the dev server's badge can sit over a button). */
async function press(button: Locator) {
  await button.focus();
  await button.press("Enter");
}

const SAVE = "**/rest/v1/rpc/save_setup";
/** Loading the shelves (any reload of the account's state reads them). */
const loadingShelves = (url: URL) => url.pathname.endsWith("/rest/v1/furniture");

/**
 * The next saves of the shelves reach the server and are saved there, but their answer never reaches the
 * browser. `hold`: they wait that long first. `blockCheck`: loading the shelves fails right after, too.
 */
async function loseTheAnswer(page: Page, { hold = 0, blockCheck = false } = {}) {
  await page.route(SAVE, async (route: Route) => {
    if (hold) await new Promise((r) => setTimeout(r, hold));
    await route.fetch();
    if (blockCheck) await page.route(loadingShelves, (r) => r.abort());
    await route.abort("connectionreset");
  });
}

async function answerAgain(page: Page) {
  await page.unroute(SAVE);
  await page.unroute(loadingShelves);
}

/** Recomputes the map sorted by `level` first, from Shelves & order. */
async function recomputeBy(page: Page, level: string) {
  await page.getByRole("button", { name: "Shelves & order", exact: true }).click();
  await page.getByRole("combobox", { name: "First by" }).selectOption(level);
  await press(page.getByRole("button", { name: "Generate map" }));
  return page.getByRole("dialog");
}

/** A browser demo of four LPs on one shelf, saved in this browser. */
const localDemo = () => {
  const records = ["Art Blakey", "Charles Mingus", "Dexter Gordon", "Sonny Rollins"].map((artist, i) => ({
    ...release(940_000 + i, artist, `Album ${4 - i}`),
    discogs_instance_id: 950_000 + i,
    id: `d${950_000 + i}`,
    origin: "import",
  }));
  return JSON.stringify({
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: {
      furniture: [{ key: "f0", name: "Bench", template: "custom", media: "lp", rows: 1, cols: 2, traversal: "rows", defaultCapacity: 2, sortIndex: 0, compartments: [] }],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 0 },
    },
    placement: records.map((r, i) => [r.id, `0:0:${i < 2 ? 0 : 1}`]),
    events: [],
    locations: [],
  });
};

test("a save whose answer is lost still counts, trying again counts right, and a demo's Undo never reaches the account", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const email = `e2e-saving-${testInfo.project.name}-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await answerForDiscogs(page);
  await page.goto("/app");
  await page.getByRole("button", { name: "Start from scratch" }).click();
  await expect(page.getByRole("heading", { name: "Build your shelf" })).toBeVisible({ timeout: 60_000 });
  await press(page.getByRole("button", { name: "Generate map" }));
  await press(page.getByRole("dialog").getByRole("button", { name: "Generate" }));
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });

  // Three records, all in the shelf's one compartment.
  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  for (const r of releases) {
    await add.getByRole("searchbox").fill("jazz");
    await add.getByRole("button", { name: new RegExp(r.title) }).click();
    const addRecord = add.getByRole("button", { name: "Add record" });
    await expect(addRecord).toBeEnabled({ timeout: 30_000 });
    await press(addRecord);
    await expect(add.getByText(`Added “${r.title}”`, { exact: false })).toBeVisible({ timeout: 30_000 });
  }
  await press(add.getByRole("button", { name: "Done" }));
  await expect(page.getByText("3 records, sorted by artist", { exact: false })).toBeVisible();

  // Sorted by title they stay in their compartment. The save lands, but neither its answer nor the check after it gets through.
  let sheet = await recomputeBy(page, "title");
  await expect(sheet.getByText("No record will change compartment.")).toBeVisible();
  await loseTheAnswer(page, { hold: 2000, blockCheck: true });
  await press(sheet.getByRole("button", { name: "Recompute" }));
  // While it saves, the sheet stays: Back waits, and Escape doesn't close it. Focus stays on the button pressed, in the sheet.
  await expect(sheet.getByRole("button", { name: "Saving…" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Saving…" })).toBeFocused();
  await expect(sheet.getByRole("button", { name: "Back" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Couldn't save your shelves. Your changes are still here: try again.")).toBeVisible({ timeout: 60_000 });
  await expect(sheet.getByRole("button", { name: "Recompute" })).toBeFocused();

  // Trying again counts against the map on screen: still no record changes compartment (not all three).
  await answerAgain(page);
  await press(sheet.getByRole("button", { name: "Recompute" }));
  await expect(page.getByText("Map updated: no record changed compartment.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("3 records, sorted by title", { exact: false })).toBeVisible();

  // Undo whose answer is lost: the map is back all the same, sorted as before the first try.
  await loseTheAnswer(page);
  await press(page.getByRole("button", { name: "Undo" }));
  await expect(page.getByText("Undone: the map is back to how it was.")).toBeVisible({ timeout: 60_000 });
  await answerAgain(page);
  await page.reload();
  await expect(page.getByText("3 records, sorted by artist", { exact: false })).toBeVisible({ timeout: 60_000 });

  // A recompute whose answer is lost: saved, said so, and kept.
  sheet = await recomputeBy(page, "title");
  await loseTheAnswer(page);
  await press(sheet.getByRole("button", { name: "Recompute" }));
  await expect(page.getByText("Map updated: no record changed compartment.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Couldn't save your shelves", { exact: false })).toHaveCount(0);
  await answerAgain(page);
  await page.reload();
  await expect(page.getByText("3 records, sorted by title", { exact: false })).toBeVisible({ timeout: 60_000 });

  // Signed out, in a browser demo: a recompute there offers its Undo…
  await clerk.signOut({ page });
  await page.goto("/");
  await page.evaluate((snapshot) => localStorage.setItem("ro:local-v1", snapshot), localDemo());
  await page.goto("/app");
  await expect(page.getByText("4 records, sorted by artist", { exact: false })).toBeVisible({ timeout: 60_000 });
  sheet = await recomputeBy(page, "title");
  await press(sheet.getByRole("button", { name: "Recompute" }));
  await expect(page.getByText(/^Map updated/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();

  // …which goes away once the account is signed in again: it would save the demo's shelves over the account's.
  await clerk.signIn({ page, emailAddress: email });
  await expect(page.getByText("3 records, sorted by title", { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/^Map updated/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});
