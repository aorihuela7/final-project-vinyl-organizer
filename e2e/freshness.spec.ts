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

/** An LP as the demo and the release route give it. */
function lp(id: number, artist: string, title: string) {
  return {
    discogs_release_id: id,
    discogs_instance_id: null as number | null,
    artist,
    title,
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
    discogs_url: `https://www.discogs.com/release/${id}`,
    date_added: null,
  };
}

test("an open demo tab refreshes records added by hand one at a time, oldest first, and the rest after a wait", async ({ page }) => {
  const HOUR = 60 * 60 * 1000;
  await page.clock.install();
  const now = Date.now();
  const demo = [lp(501, "Abba", "Arrival"), lp(502, "Beck", "Odelay")].map((r, i) => ({ ...r, discogs_instance_id: 9000 + i }));
  // Three records added by hand, refreshed nine, eight and seven hours ago; the demo itself seven hours ago.
  const added = [
    { ...lp(709, "Cream", "Disraeli Gears"), id: "a9", origin: "added", synced_at: new Date(now - 9 * HOUR).toISOString() },
    { ...lp(708, "Doors", "L.A. Woman"), id: "a8", origin: "added", synced_at: new Date(now - 8 * HOUR).toISOString() },
    { ...lp(707, "Eagles", "Desperado"), id: "a7", origin: "added", synced_at: new Date(now - 7 * HOUR).toISOString() },
  ];
  const records = [...demo.map((r) => ({ ...r, id: `d${r.discogs_instance_id}`, origin: "import" })), ...added];
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date(now - 7 * HOUR).toISOString(),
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
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
  await page.route("**/api/demo", (route) => route.fulfill({ json: { records: demo, fetchedAt: new Date().toISOString() } }));
  // The release route lets one through, then says too many in a minute.
  const asked: number[] = [];
  let allowed = 1;
  await page.route(/\/api\/discogs\/release\?id=/, (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("id"));
    asked.push(id);
    if (allowed-- <= 0) return route.fulfill({ status: 429, json: { code: "too_many", retryAfterMs: 40_000 } });
    const { discogs_instance_id: _instance, ...record } = { ...added.find((r) => r.discogs_release_id === id)!, title: `Fresh ${id}` };
    void _instance;
    return route.fulfill({ json: { record, fetchedAt: new Date().toISOString() } });
  });

  // Opened seven hours later: the oldest record first, and nothing after the one refused.
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => asked).toEqual([709, 708]);
  await page.waitForTimeout(500);
  expect(asked).toEqual([709, 708]);

  // A minute later, coming back to the tab: the two left behind, oldest first (the one refreshed a minute ago waits).
  allowed = 10;
  await page.clock.fastForward(61_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => asked).toEqual([709, 708, 708, 707]);
  await page.getByLabel("Search for an artist or a title in your collection").fill("fresh 707");
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("Fresh 707");
});

test("an open demo tab drops a record added by hand whose release Discogs says twice is gone, says so, and waits while Discogs is busy", async ({ page }) => {
  const HOUR = 60 * 60 * 1000;
  await page.clock.install();
  const now = Date.now();
  const demo = [lp(501, "Abba", "Arrival"), lp(502, "Beck", "Odelay")].map((r, i) => ({ ...r, discogs_instance_id: 9000 + i }));
  // Three records added by hand, refreshed nine, eight and seven hours ago.
  const added = [
    { ...lp(709, "Cream", "Disraeli Gears"), id: "a9", origin: "added", synced_at: new Date(now - 9 * HOUR).toISOString() },
    { ...lp(708, "Doors", "L.A. Woman"), id: "a8", origin: "added", synced_at: new Date(now - 8 * HOUR).toISOString() },
    { ...lp(707, "Eagles", "Desperado"), id: "a7", origin: "added", synced_at: new Date(now - 7 * HOUR).toISOString() },
  ];
  const records = [...demo.map((r) => ({ ...r, id: `d${r.discogs_instance_id}`, origin: "import" })), ...added];
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date(now - 9 * HOUR).toISOString(),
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
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
  await page.route("**/api/demo", (route) => route.fulfill({ json: { records: demo, fetchedAt: new Date().toISOString() } }));
  // As the release route answers since Discogs' own answer crosses the server cache: gone (404), then busy once (503).
  const asked: number[] = [];
  let busy = 1;
  await page.route(/\/api\/discogs\/release\?id=/, (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("id"));
    asked.push(id);
    if (id === 709) return route.fulfill({ status: 404, json: { code: "release_not_found" } });
    if (id === 708 && busy-- > 0) return route.fulfill({ status: 503, json: { code: "discogs_busy", retryAfterMs: 5000 } });
    const { discogs_instance_id: _instance, ...record } = { ...added.find((r) => r.discogs_release_id === id)!, title: `Fresh ${id}` };
    void _instance;
    return route.fulfill({ json: { record, fetchedAt: new Date().toISOString() } });
  });

  // The gone one goes once Discogs says so twice, and the visitor is told; the busy answer stops the round, so the
  // newest one isn't asked for yet.
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => asked).toEqual([709, 709, 708]);
  await expect(page.getByRole("status").filter({ hasText: "A record you added is no longer on Discogs, so it left your shelf." })).toBeVisible();
  const search = page.getByLabel("Search for an artist or a title in your collection");
  await search.fill("cream");
  await expect(page.getByText("No records match “cream”.")).toBeVisible();
  await search.fill("doors");
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("L.A. Woman");
  await page.waitForTimeout(500);
  expect(asked).toEqual([709, 709, 708]);

  // A minute later, coming back to the tab: the two left, oldest first; the gone one isn't asked for again.
  await search.fill("");
  await page.clock.fastForward(61_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => asked).toEqual([709, 709, 708, 708, 707]);
  await search.fill("fresh 708");
  await expect(page.getByRole("listbox").getByRole("option").first()).toContainText("Fresh 708");
});
