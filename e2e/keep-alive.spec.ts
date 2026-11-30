import type { Page } from "@playwright/test";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { ensureTestUser } from "../scripts/lib/clerk-test";
import { expect, recordCard, skipTour, test } from "./fixtures";

/**
 * Leaving the app and coming back. After a client-side navigation (the brand
 * link, Back) Next keeps /app alive but hidden, with its state: what it was
 * doing goes on when it's shown again, and what the landing page asks for
 * (the demo, an import, Help) reaches it. No Discogs here: the demo route
 * and the import's start are answered by the test.
 */

/** The demo route's answer: 40 LPs by 40 artists. */
function demoPayload() {
  const records = Array.from({ length: 40 }, (_, i) => ({
    discogs_release_id: 910_000 + i,
    discogs_instance_id: 810_000 + i,
    artist: `Artist ${String.fromCharCode(65 + (i % 26))}${i}`,
    title: `Album ${i}`,
    year: 1970 + (i % 30),
    label: "Label",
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
    discogs_url: `https://www.discogs.com/release/${910_000 + i}`,
    date_added: null,
  }));
  return { records, fetchedAt: new Date().toISOString() };
}

/** Answers the demo route: `answer(n)` for the n-th call (from 0), after `delayMs`. Returns the calls so far. */
async function demoRoute(page: Page, answer: (call: number) => { status: number; delayMs?: number } = () => ({ status: 200 })) {
  const calls: number[] = [];
  await page.route("**/api/demo", async (route) => {
    const call = calls.length;
    calls.push(Date.now());
    const { status, delayMs = 0 } = answer(call);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (status !== 200) return route.fulfill({ status, json: { code: "discogs_busy", retryAfterMs: 1000 } });
    return route.fulfill({ json: demoPayload() });
  });
  // The record card asks for tracklists: none here.
  await page.route("**/api/discogs/release/**", (route) => route.fulfill({ json: { tracklist: [] } }));
  return calls;
}

const brandLink = (page: Page) => page.locator("header").getByRole("link", { name: "Record Organizer" });
const landingTitle = (page: Page) => page.getByRole("heading", { name: "Know where every record is, and where the next one goes." });
const demoSaved = (page: Page) => page.evaluate(() => !!localStorage.getItem("ro:local-v1"));

/** The brand link to the landing page; `stayMs` there; then the browser's Back to the app. */
async function leaveAndComeBack(page: Page, stayMs: number) {
  await brandLink(page).click();
  await expect(landingTitle(page)).toBeVisible();
  await page.waitForTimeout(stayMs);
  await page.goBack();
  await expect(page).toHaveURL(/\/app/);
}

test("a demo that loads while the visitor is away shows when they come back", async ({ page }) => {
  test.setTimeout(120_000);
  const calls = await demoRoute(page, () => ({ status: 200, delayMs: 3000 }));
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Try the demo collection" }).click();
  await expect(page.getByText("Loading the demo collection from Discogs…")).toBeVisible();
  // The demo's answer comes while the landing page is on screen.
  await leaveAndComeBack(page, 5000);
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("status").filter({ hasText: "Demo ready" })).toBeVisible();
  expect(await demoSaved(page)).toBe(true);
  // Asked for once: coming back doesn't load it again.
  expect(calls).toHaveLength(1);
});

test("a busy demo tries again when the visitor comes back, and not while they're away", async ({ page }) => {
  test.setTimeout(120_000);
  // The first try finds the demo busy; the next one gets it.
  const calls = await demoRoute(page, (call) => ({ status: call === 0 ? 503 : 200 }));
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Try the demo collection" }).click();
  await expect(page.getByText("A lot of people are trying the demo right now. Trying again in a few seconds…")).toBeVisible();
  // Away for longer than the five seconds it waits before trying again.
  await brandLink(page).click();
  await expect(landingTitle(page)).toBeVisible();
  await page.waitForTimeout(8000);
  expect(calls).toHaveLength(1);
  await page.goBack();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 15_000 });
  expect(calls).toHaveLength(2);
});

test("after the app has started, coming back keeps it working, and the landing page's demo and Help reach it", async ({ page }) => {
  test.setTimeout(150_000);
  await demoRoute(page);
  // The app's first screen, then the landing page's demo link (the app had answered its own address already).
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await brandLink(page).click();
  await expect(landingTitle(page)).toBeVisible();
  await page.getByRole("link", { name: "Try the demo collection" }).click();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });

  // Away and back: the same map, and search still finds a record.
  await leaveAndComeBack(page, 1000);
  await expect(page.locator("[data-map]")).toBeVisible();
  await page.getByRole("combobox", { name: "Search for an artist or a title in your collection" }).fill("Album 7");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  await expect(recordCard(page).getByText(/% in from the left/)).toBeVisible();
  await page.screenshot({ path: `test-results/keep-alive-back-${test.info().project.name}.png` });

  // Help on the landing page starts the tour on the app, each time it's pressed there.
  const tour = page.getByRole("dialog").filter({ hasText: "1 of 7" });
  for (let i = 0; i < 2; i++) {
    if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");
    await brandLink(page).click();
    await expect(landingTitle(page)).toBeVisible();
    await page.getByRole("button", { name: /^Help/ }).click();
    await expect(tour).toBeVisible({ timeout: 60_000 });
    await expect(page).toHaveURL(/\/app$/);
    await page.keyboard.press("Escape");
    await expect(tour).toHaveCount(0);
  }
});

test("a demo tab follows what another tab saved while the visitor was away from it", async ({ page, context }) => {
  test.setTimeout(120_000);
  await demoRoute(page);
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  // This tab leaves the app (Next keeps it, hidden); meanwhile another tab takes a record out.
  await brandLink(page).click();
  await expect(landingTitle(page)).toBeVisible();
  const other = await context.newPage();
  await skipTour(other);
  await demoRoute(other);
  await other.goto("/app");
  await expect(other.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await other.getByRole("combobox", { name: "Search for an artist or a title in your collection" }).fill("Album 3");
  await other.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  const card = recordCard(other);
  // With routes answered by the test, Next's dev badge can cover a phone sheet's buttons: pressed with the keyboard.
  await card.getByRole("button", { name: "Take it out…" }).press("Enter");
  await card.getByRole("button", { name: "Gig bag" }).press("Enter");
  await expect(card.getByText("Out of the shelf: Gig bag.")).toBeVisible();
  await other.close();
  // Back to the first tab's app: the record taken out shows, so a change made here keeps it.
  await page.bringToFront();
  await page.goBack();
  await expect(page.getByText("1 record taken out")).toBeVisible();
});

test("the simulator's button comes back after leaving in the middle of a run", async ({ page }) => {
  test.setTimeout(150_000);
  // A big collection, so a run takes a moment: 4,000 LPs on a 10×10 shelf.
  const records = Array.from({ length: 4000 }, (_, i) => ({
    id: `k${i}`,
    discogs_release_id: 700_000 + i,
    discogs_instance_id: 710_000 + i,
    artist: `Artist ${String(i % 900).padStart(3, "0")}`,
    title: `Title ${i}`,
    year: 1960 + (i % 50),
    label: "Label",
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
    discogs_url: `https://www.discogs.com/release/${700_000 + i}`,
    date_added: null,
    origin: "import",
  }));
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: {
      furniture: [{ key: "f0", name: "Wall", template: "custom", media: "lp", rows: 10, cols: 10, traversal: "rows", defaultCapacity: 45, sortIndex: 0, compartments: [] }],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 },
    },
    placement: records.map((r, i) => [r.id, `0:${Math.floor(Math.floor(i / 40) / 10)}:${Math.floor(i / 40) % 10}`]),
    events: [],
    locations: [],
  };
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Shelves & order" }).click();
  const run = page.getByRole("region", { name: "Purchase simulator" }).getByRole("button");
  await run.scrollIntoViewIfNeeded();
  await run.click();
  await expect(run).toHaveText("Running…");
  // Left while it runs, and back.
  await leaveAndComeBack(page, 1000);
  await expect(run).toHaveText("Replay 100 purchases", { timeout: 15_000 });
  await expect(run).toBeEnabled();
});

test("signed in, an import asked for on the landing page after visiting the app starts", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(150_000);
  await setupClerkTestingToken({ page });
  // The import's answer comes from here, so Discogs isn't called: the user doesn't exist.
  const starts: unknown[] = [];
  await page.route("**/api/import/start", async (route) => {
    starts.push(route.request().postDataJSON());
    const now = new Date().toISOString();
    await route.fulfill({
      json: {
        job: {
          id: "00000000-0000-4000-8000-000000000002",
          status: "error",
          source: "discogs",
          discogs_username: "no-such-user-zz9q",
          next_page: 1,
          total_pages: null,
          items_total: null,
          items_done: 0,
          last_error: "user_not_found",
          created_at: now,
          finished_at: now,
        },
      },
    });
  });
  await page.goto("/");
  const email = `e2e-keepalive-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });

  await brandLink(page).click();
  await expect(landingTitle(page)).toBeVisible();
  await page.getByRole("combobox", { name: "Your Discogs username" }).fill("no-such-user-zz9q");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("We couldn't find the Discogs user “no-such-user-zz9q”. Check the spelling.")).toBeVisible({ timeout: 60_000 });
  expect(starts).toEqual([{ source: "discogs", username: "no-such-user-zz9q" }]);
  // Answered: the address doesn't ask again on a reload.
  expect(new URL(page.url()).search).toBe("");
});
