import { expect, test, type Page, type Route } from "@playwright/test";
import { clerk } from "@clerk/testing/playwright";
import { ensureTestUser } from "../scripts/lib/clerk-test";
import { recordCard, skipTour } from "./fixtures";

/** The tour opens a record's tracklist: an empty one, so tests don't call Discogs for it. */
async function noTracklist(page: Page) {
  await page.route("**/api/discogs/release/**", (route) => route.fulfill({ json: { tracklist: [] } }));
}

/** v2: the guided tour, the language selector, tracklists, and singles on their own shelf. */
test("the tour is offered on the first demo visit and walks through seven steps", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await noTracklist(page);
  await page.goto("/app?start=demo");
  const offer = page.getByRole("dialog", { name: "Want a quick tour?" });
  await expect(offer).toBeVisible({ timeout: 60_000 });
  // With mocked routes Next's dev badge grows ("Cache disabled") and, on phones, covers this button: use the keyboard.
  await offer.getByRole("button", { name: "Show me around" }).press("Enter");
  // The marker on the found record (the others wait at the start of their rails, parked).
  const marker = page.locator('[data-map] [data-rail-marker="found"]');
  const foundSlot = page.locator('[data-map] [data-slot]:has([data-found="true"])');
  const titles = ["Search", "The record detail", "The brass rail", "A compartment", "Add a new record", "Shelves & order", "Done"];
  for (let i = 1; i <= 7; i++) {
    const step = page.getByRole("dialog").filter({ hasText: `${i} of 7` });
    await expect(step).toBeVisible();
    await expect(step.getByRole("heading", { name: titles[i - 1] })).toBeVisible();
    await expect(step.getByRole("button", { name: i === 7 ? "Done" : "Next" })).toBeFocused();
    if (titles[i - 1] === "The brass rail") {
      // The record shown just before is marked, so the rail's marker is there to explain, and how to use it is said.
      await expect(marker).toHaveCount(1);
      await expect(foundSlot).toHaveCount(1);
      await expect(step.getByText("Tap or click a letter to jump there. Drag the marker and let go to open the record at that spot, or use the arrow keys and press Enter.", { exact: false })).toBeVisible();
      // Outside the tour no record is picked: the step says what the parked brass marker is.
      await expect(step.getByText("Until you pick a record, the marker is brass and waits at the left end.", { exact: false })).toBeVisible();
      // The spotlight holds the whole marker it talks about, which hangs under the rail, its 2 px ring included.
      await expect
        .poll(async () => {
          const spot = await page.locator("[data-tour-spotlight]").boundingBox();
          const pill = await marker.locator("span").first().boundingBox();
          return !!spot && !!pill && pill.y - 2 >= spot.y && pill.y + pill.height + 2 <= spot.y + spot.height;
        })
        .toBe(true);
    }
    await step.getByRole("button", { name: i === 7 ? "Done" : "Next" }).click();
  }
  // The tour leaves the map as it found it: nothing was picked before, so nothing is marked now.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(marker).toHaveCount(0);
  await expect(foundSlot).toHaveCount(0);
  // Started from the offer, which is gone: focus goes to the search (to Help on touch screens, so no keyboard pops up).
  if (testInfo.project.name === "mobile") await expect(page.getByRole("button", { name: /^Help/ })).toBeFocused();
  else await expect(page.getByLabel("Search for an artist or a title in your collection")).toBeFocused();
  await page.reload();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("dialog", { name: "Want a quick tour?" })).toHaveCount(0);

  // Help in the header shows it again, without an account, and gives back the record the user had picked.
  await page.getByLabel("Search for an artist or a title in your collection").fill("a");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  await expect(recordCard(page)).toBeVisible();
  // On phones the record card is a sheet over the map (and over Help).
  if (testInfo.project.name === "mobile") await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();
  const picked = { slot: await foundSlot.getAttribute("data-slot"), record: await marker.getAttribute("aria-valuetext") };
  await page.getByRole("button", { name: /^Help/ }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "1 of 7" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog").filter({ hasText: "3 of 7" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog").filter({ hasText: "of 7" })).toHaveCount(0);
  await expect(foundSlot).toHaveAttribute("data-slot", picked.slot!);
  await expect(marker).toHaveAttribute("aria-valuetext", picked.record!);
  if (testInfo.project.name === "desktop") await expect(recordCard(page)).toBeVisible();
});

test("turning down the tour offer leaves focus on the search, or on Help on a phone, since nothing opened it", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await noTracklist(page);
  // A small demo saved in this browser: no server and no Discogs, and the offer of a first visit.
  const records = ["Abba", "Beck", "Cream", "Doors"].map((artist, i) => ({
    id: `t${i}`,
    discogs_release_id: 950_000 + i,
    discogs_instance_id: 960_000 + i,
    artist,
    title: `${artist} 1`,
    year: 1970,
    label: "Label",
    genre: "Rock",
    styles: [],
    format_name: "Vinyl",
    format_qty: 1,
    format_descriptions: ["LP"],
    media: "vinyl",
    size_inches: 12,
    format_group: "lp",
    cover_url: null,
    thumb_url: null,
    discogs_url: `https://www.discogs.com/release/${950_000 + i}`,
    date_added: null,
    origin: "import",
  }));
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: {
      furniture: [{ key: "f0", name: "Bench", template: "custom", media: "lp", rows: 1, cols: 2, traversal: "rows", defaultCapacity: 20, sortIndex: 0, compartments: [] }],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 },
    },
    placement: records.map((r) => [r.id, "0:0:0"]),
    events: [],
    locations: [],
  };
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    localStorage.removeItem("ro:tour");
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
  const where = () =>
    testInfo.project.name === "mobile" ? page.getByRole("button", { name: /^Help/ }) : page.getByLabel("Search for an artist or a title in your collection");
  const offer = page.getByRole("dialog", { name: "Want a quick tour?" });

  await page.goto("/app");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Escape");
  await expect(offer).toHaveCount(0);
  await expect(where()).toBeFocused();

  // The same with "Not now", offered again once the answer is forgotten.
  await page.evaluate(() => localStorage.removeItem("ro:tour"));
  await page.reload();
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.getByRole("button", { name: "Not now" }).press("Enter");
  await expect(offer).toHaveCount(0);
  await expect(where()).toBeFocused();
});

test("changing the language keeps the open record and translates the app", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTour(page);
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Search for an artist or a title in your collection").fill("a");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  await expect(recordCard(page)).toBeVisible();
  if (await page.getByRole("dialog").count()) await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();
  await page.getByLabel("Language").selectOption("es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByPlaceholder("Busca un artista o un título en tu colección")).toBeVisible();
  // The Discogs notice stays in English, as the terms require.
  await expect(page.getByText("is not affiliated with, sponsored or endorsed by Discogs")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sabe dónde está cada disco, y dónde va el próximo.");
});

test("picking a record inside a compartment moves the outline and the rail marker to it", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTour(page);
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  const foundSlot = page.locator('[data-map] [data-slot]:has([data-found="true"])');
  const marker = page.locator('[data-map] [data-rail-marker="found"]');

  // First a search: its compartment gets the outline and the marker moves to it.
  await page.getByLabel("Search for an artist or a title in your collection").fill("a");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  await expect(foundSlot).toHaveCount(1);
  await expect(marker).toHaveCount(1);
  const slotBefore = await foundSlot.getAttribute("data-slot");
  const markerBefore = await marker.getAttribute("style");
  // On phones the record card is a sheet over the map.
  if (await page.getByRole("dialog").count()) await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();

  // Then open another compartment on the map and pick a record from its list.
  const slots = page.locator("[data-map] [data-slot]");
  const other = (await slots.first().getAttribute("data-slot")) !== slotBefore ? slots.first() : slots.nth(1);
  const otherId = await other.getAttribute("data-slot");
  await other.getByRole("button").first().click();
  const compartment = page.getByRole("dialog");
  await expect(compartment.getByText("Records in this compartment, left to right")).toBeVisible();
  await compartment.locator("ol button").first().click();
  await expect(recordCard(page)).toBeVisible();

  // The map follows the record that's open, not the one found before.
  await expect(foundSlot).toHaveAttribute("data-slot", otherId!);
  await expect(marker).toHaveCount(1);
  await expect(marker).not.toHaveAttribute("style", markerBefore!);
});

test("dragging the rail's marker and letting go picks the record at that spot", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTour(page);
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  const foundSlot = page.locator('[data-map] [data-slot]:has([data-found="true"])');
  await page.getByLabel("Search for an artist or a title in your collection").fill("a");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  if (await page.getByRole("dialog").count()) await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();
  const marker = page.locator('[data-map] [data-rail-marker="found"]');
  await expect(marker).toBeVisible();
  const before = await marker.getAttribute("aria-valuetext");
  const slotBefore = await foundSlot.getAttribute("data-slot");

  // Drag it to the end of the rail and let go.
  // Hovering waits until the marker stops moving (the page scrolls to the record first).
  await marker.hover();
  const box = (await marker.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const railBox = (await page.locator('[data-map] nav[data-tour="rail"]').first().boundingBox())!;
  await page.mouse.move(railBox.x + railBox.width - 2, box.y + box.height / 2, { steps: 8 });
  await page.screenshot({ path: "test-results/rail-dragging.png" });
  await page.mouse.up();

  await expect(marker).not.toHaveAttribute("aria-valuetext", before!);
  // Let go near the end of the rail: one of the last records.
  const last = Number(await marker.getAttribute("aria-valuemax"));
  await expect.poll(async () => Number(await marker.getAttribute("aria-valuenow"))).toBeGreaterThan(last - 10);
  await expect(foundSlot).not.toHaveAttribute("data-slot", slotBefore!);
});

test("a record shows its tracklist from Discogs, and singles live on their own shelf", async ({ page, request }) => {
  test.setTimeout(120_000);
  await skipTour(page);
  const demo = (await (await request.get("/api/demo")).json()) as { records: Array<{ title: string; format_group?: string }> };
  const hasSingles = demo.records.some((r) => r.format_group === "single");
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  if (hasSingles) await expect(page.getByRole("region", { name: "Singles box" })).toBeVisible();
  await page.getByLabel("Search for an artist or a title in your collection").fill("e");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  const card = recordCard(page);
  await expect(card.getByRole("heading", { name: "Tracklist" })).toBeVisible();
  await expect(card.getByText(/^(A|B|1)1?$/).first().or(card.getByText("Discogs has no tracklist for this release."))).toBeVisible({ timeout: 30_000 });
});

test("a record taken out to a temporary location shows where it is, and goes back to its spot", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTour(page);
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Search for an artist or a title in your collection").fill("a");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  const card = recordCard(page);
  await card.getByRole("button", { name: "Take it out…" }).click();
  await card.getByRole("button", { name: "Gig bag" }).click();
  await expect(card.getByText("Out of the shelf: Gig bag.")).toBeVisible();
  // It stays out after a reload, listed by place.
  await page.reload();
  await expect(page.getByText("1 record taken out")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Put it back" }).first().click();
  // Said at the top of the page and in the record's row, where it was pressed.
  await expect(page.getByText("Back on the shelf. Its spot is highlighted on the map.")).toBeVisible();
  await expect(page.getByText(/^Back on the shelf: /)).toBeVisible();
  await expect(page.getByText("1 record taken out")).toHaveCount(0);
});

test("guest mode: a read-only link shows the shelf without an account, until it's turned off", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(240_000);
  await skipTour(page);
  const email = `e2e-guest-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app?start=demo");
  await expect(page.getByRole("region", { name: "Living room" })).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Shelves & order" }).click();
  await page.getByRole("button", { name: "Create a link" }).click();
  const url = await page.getByLabel("Guest link").inputValue();
  expect(url).toMatch(/\/s\/[A-Za-z0-9_-]{20,}$/);
  // Until when guests can see it: the time (with the day past midnight), then why, as two sentences.
  await expect(
    page.getByText(/^Guests can see your shelf until (\w+day at )?\d{1,2}:\d{2}\s?[AP]M\. Its Discogs data must be less than six hours old, and updating it gives six more hours\.$/),
  ).toBeVisible();

  const guestContext = await browser.newContext();
  await skipTour(guestContext);
  const guest = await guestContext.newPage();
  await guest.clock.install();
  await guest.goto(url);
  await expect(guest.getByRole("heading", { name: "A shared shelf" })).toBeVisible({ timeout: 60_000 });
  await expect(guest.getByRole("region", { name: "Living room" })).toBeVisible();
  await guest.getByLabel("Search for an artist or a title on this shelf").fill("a");
  await guest.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  await expect(recordCard(guest)).toBeVisible();
  // Read-only: no taking out, no adding.
  await expect(guest.getByRole("button", { name: "Take it out…" })).toHaveCount(0);
  await expect(guest.getByRole("button", { name: "+ Add a new record" })).toHaveCount(0);

  // The guest's tab stays open for seven hours: coming back to it, the shelf hides (six-hour rule).
  await guest.clock.setSystemTime(new Date(Date.now() + 7 * 60 * 60 * 1000));
  await guest.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(guest.getByText("This shelf hasn't been updated in the last six hours", { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(guest.getByRole("region", { name: "Living room" })).toHaveCount(0);
  await guest.clock.setSystemTime(new Date());

  await page.getByRole("button", { name: "Turn off the link" }).click();
  await expect(page.getByText("The link is off.")).toBeVisible();
  await guest.reload();
  await expect(guest.getByText("This link doesn't work anymore")).toBeVisible({ timeout: 60_000 });
  await guestContext.close();
});

/** The browser demo as saved in localStorage: just what a shared shelf needs. */
type DemoSnapshot = {
  records: unknown[];
  placement: Array<[string, string]>;
  config: {
    settings: { sortLevels: string[]; ignoreArticles: boolean; slackPct: number; thicknessByFormat?: boolean };
    furniture: Array<{
      key: string;
      name: string;
      template: string;
      media: string;
      rows: number;
      cols: number;
      traversal: string;
      defaultCapacity: number;
      sortIndex: number;
      section?: string | null;
      compartments: Array<{ row: number; col: number; status: string; capacity?: number | null }>;
    }>;
  };
};

/**
 * What the shared_shelf() database function returns for a guest link, built from the
 * browser demo's own layout: no account and no real link needed. Compartment ids are the
 * demo's position keys, so its placements point at them.
 */
async function sharedShelfFromDemo(page: Page) {
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  const snapshot = (await page.evaluate(() => JSON.parse(localStorage.getItem("ro:local-v1") ?? "null"))) as DemoSnapshot;
  const { settings, furniture } = snapshot.config;
  return {
    stale: false,
    last_synced_at: new Date().toISOString(),
    settings: { sort_levels: settings.sortLevels, ignore_articles: settings.ignoreArticles, slack_pct: settings.slackPct, thickness_by_format: !!settings.thicknessByFormat },
    furniture: furniture.map((f) => ({
      id: f.key,
      name: f.name,
      template: f.template,
      media: f.media === "lp" ? "vinyl" : f.media,
      rows: f.rows,
      cols: f.cols,
      traversal: f.traversal,
      default_capacity: f.defaultCapacity,
      sort_index: f.sortIndex,
      section: f.section ?? null,
      compartments: f.compartments.map((c) => ({ id: `${f.sortIndex}:${c.row}:${c.col}`, row: c.row, col: c.col, status: c.status, capacity: c.capacity ?? null })),
    })),
    placements: snapshot.placement,
    records: snapshot.records,
    locations: [],
  };
}

test("Help on a shared shelf runs a short tour right there, and never leaves the shelf", async ({ page }) => {
  test.setTimeout(120_000);
  await skipTour(page);
  await noTracklist(page);
  const shelf = await sharedShelfFromDemo(page);
  const answer = (body: unknown) => (route: Route) =>
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  await page.route("**/rest/v1/rpc/shared_shelf", answer(shelf));
  const link = "/s/e2eGuestTourLinkToken01";
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "A shared shelf" })).toBeVisible({ timeout: 60_000 });
  // It's the owner's collection the guest searches, not their own.
  await expect(page.getByPlaceholder("Search for an artist or a title on this shelf")).toBeVisible();
  // A stranger's shelf: artists to try (the empty card on larger screens, under the search on phones).
  await expect(page.getByRole("group", { name: "Try:" }).getByRole("button")).toHaveCount(4);

  await page.getByRole("button", { name: /^Help/ }).click();
  const titles = ["Search", "The record detail", "The brass rail", "A compartment", "Done"];
  for (let i = 1; i <= titles.length; i++) {
    const step = page.getByRole("dialog").filter({ hasText: `${i} of ${titles.length}` });
    await expect(step.getByRole("heading", { name: titles[i - 1] })).toBeVisible();
    if (i === 2) await expect(recordCard(page)).toBeVisible();
    if (i === 3) await expect(page.locator('[data-map] [data-rail-marker="found"]')).toHaveCount(1);
    await step.getByRole("button", { name: i === titles.length ? "Done" : "Next" }).click();
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${link}$`));
  await expect(page.locator('[data-map] [data-slot]:has([data-found="true"])')).toHaveCount(0);

  // A link that doesn't work anymore: Help says what a shared shelf is, still on the same page.
  await page.unroute("**/rest/v1/rpc/shared_shelf");
  await page.route("**/rest/v1/rpc/shared_shelf", answer(null));
  await page.reload();
  await expect(page.getByText("This link doesn't work anymore")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Help/ }).click();
  const help = page.getByRole("dialog", { name: "About shared shelves" });
  await expect(help).toBeVisible();
  await help.getByRole("button", { name: "Close" }).click();
  await expect(help).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${link}$`));
});

test("Help on the landing page runs the tour on the demo right away", async ({ page }) => {
  test.setTimeout(120_000);
  await noTracklist(page);
  // The app's first screen offers the demo with the landing page's words.
  await page.goto("/app");
  await expect(page.getByRole("button", { name: "Try the demo collection" })).toBeVisible({ timeout: 60_000 });

  await page.goto("/");
  await page.getByRole("button", { name: /^Help/ }).click();
  // No "we'll show you around later" screen and no offer first: the demo loads and the tour starts.
  await expect(page.getByRole("dialog").filter({ hasText: "1 of 7" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("dialog", { name: "Want a quick tour?" })).toHaveCount(0);
  await expect(page.getByText("We'll show you around as soon as your shelf is ready.")).toHaveCount(0);
  // Asked for once: the address forgets it, so a reload doesn't start the tour again.
  await expect(page).toHaveURL(/\/app$/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
