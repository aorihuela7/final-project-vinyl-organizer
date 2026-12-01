import type { Page, Route } from "@playwright/test";
import { expect, locatorMiss, recordCard, test } from "./fixtures";

/**
 * "Add a new record" in the browser demo, with a small shelf seeded in this
 * browser and Playwright answering for Discogs (search and releases), so no
 * request reaches Discogs and every place is known in advance.
 */

type Hit = Record<string, unknown> & { discogs_release_id: number; artist: string; title: string };

function hit(id: number, artist: string, title: string, extra: Record<string, unknown> = {}): Hit {
  return {
    discogs_release_id: id,
    discogs_instance_id: null,
    artist,
    title,
    year: 1959,
    label: "Columbia",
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
    country: "US",
    catno: null,
    ...extra,
  };
}

/**
 * A shelf named Bench, one row of `cols` compartments of `capacity`, with these records in its first compartment,
 * fetched from Discogs at `fetchedAt` (now by default).
 */
function seed(
  page: Page,
  { cols, capacity, records, fetchedAt = new Date().toISOString() }: { cols: number; capacity: number; records: Array<[artist: string, title: string]>; fetchedAt?: string },
) {
  const stored = records.map(([artist, title], i) => {
    const { country: _country, catno: _catno, ...record } = hit(500_000 + i, artist, title);
    void [_country, _catno];
    return { ...record, id: `d${i}`, origin: "import" };
  });
  const snapshot = {
    version: 2,
    records: stored,
    fetchedAt,
    config: {
      furniture: [{ key: "f0", name: "Bench", template: "custom", media: "lp", rows: 1, cols, traversal: "rows", defaultCapacity: capacity, sortIndex: 0, compartments: [] }],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 },
    },
    placement: stored.map((r) => [r.id, "0:0:0"]),
    events: [],
    locations: [],
  };
  return page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
}

/** The server's clock in the Date header every answer has (the test's clock: a page's clock may be moved). */
const serverDate = () => ({ date: new Date().toUTCString() });

/**
 * Answers the Discogs routes with these results, with the time they came from Discogs and the server's clock, as the
 * routes do; counts the searches.
 */
async function discogs(page: Page, results: Hit[], { searchDelay = 0 } = {}) {
  const calls = { search: 0 };
  await page.route("**/api/discogs/search**", async (route: Route) => {
    calls.search++;
    const fetchedAt = new Date().toISOString();
    if (searchDelay) await new Promise((r) => setTimeout(r, searchDelay));
    await route.fulfill({ json: { results, fetchedAt }, headers: serverDate() }).catch(() => {});
  });
  await page.route(/\/api\/discogs\/release\?id=/, (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("id"));
    const found = results.find((r) => r.discogs_release_id === id);
    if (!found) return route.fulfill({ status: 404, json: { code: "release_not_found" } });
    // A release has no country or catalog number fields: those only come with search results, for display.
    const { country: _country, catno: _catno, ...record } = found;
    void [_country, _catno];
    return route.fulfill({ json: { record, fetchedAt: new Date().toISOString() }, headers: serverDate() });
  });
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));
  return calls;
}

const waltz = hit(900_001, "Bill Evans Trio", "Waltz For Debby", { catno: "RLP 9399", format_descriptions: ["LP", "Album", "Mono"] });
const waltzReissue = hit(900_002, "Bill Evans Trio", "Waltz For Debby", { year: 2010, country: "Europe", catno: "OJC20 210-1", format_descriptions: ["LP", "Album", "Reissue", "180 Gram"] });
const maiden = hit(900_003, "Herbie Hancock", "Maiden Voyage", { label: "Blue Note", catno: "BLP 4195" });
const soWhat = hit(900_004, "Miles Davis", "So What", { catno: "4-41539", format_descriptions: ['7"', "45 RPM", "Single"], size_inches: 7, format_group: "single" });
const kindOfBlueAgain = hit(900_005, "Miles Davis", "Kind of Blue", { year: 1997, catno: "CK 64935", format_descriptions: ["LP", "Album", "Reissue"] });

test("entering records in a row: the dialog stays open, says where each one went, and Undo is right there", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  const calls = await discogs(page, [waltz, waltzReissue, maiden, soWhat, kindOfBlueAgain], { searchDelay: 1200 });
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });

  const open = page.getByRole("button", { name: "+ Add a new record" }).first();
  await open.click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  const search = add.getByRole("searchbox");
  await expect(search).toBeFocused();

  // Text that drops under two characters mid-search leaves no "Searching Discogs…" behind.
  await search.fill("bi");
  await expect(add.getByText("Searching Discogs…")).toBeVisible();
  await search.fill("b");
  await expect(add.getByText("Searching Discogs…")).toHaveCount(0);
  await page.waitForTimeout(600);
  await expect(add.getByText("Searching Discogs…")).toHaveCount(0);

  // Editions can be told apart: format, year, country, label, catalog number, and the shelf they go on.
  await search.fill("waltz for debby");
  const rows = add.getByRole("listitem");
  await expect(rows.filter({ hasText: "Vinyl, LP, Album, Reissue, 180 Gram" })).toContainText("2010, Europe, Columbia, OJC20 210-1");
  await expect(rows.filter({ hasText: "So What" })).toContainText('Vinyl, 7", 45 RPM, Single');
  await expect(rows.filter({ hasText: "So What" }).getByText("Single", { exact: true })).toBeVisible();
  await expect(add.getByRole("link", { name: "Data provided by Discogs" })).toBeVisible();
  const searches = calls.search;

  // Choosing says where it goes, between which records (by title and artist), and moves focus there.
  await add.getByRole("button", { name: /OJC20 210-1/ }).click();
  const where = add.getByRole("heading", { name: /It goes in Bench, column 1/ });
  await expect(where).toBeFocused();
  await expect(add.getByText("Right before “A Love Supreme” by John Coltrane.")).toBeVisible();
  // First in its compartment, and the drawing's locator points at it, not at the wall or its neighbor.
  const miss = await locatorMiss(add.locator("section").filter({ has: page.getByRole("heading", { name: /It goes in/ }) }));
  expect(miss.marker).toBeLessThan(1);
  expect(miss.tick).toBeLessThan(1);
  await expect(add.getByText("Europe, OJC20 210-1")).toBeVisible();

  // "Pick another" goes back to the same list without asking Discogs again.
  await add.getByRole("button", { name: "Pick another" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("waltz for debby");
  await expect(add.getByRole("button", { name: /OJC20 210-1/ })).toBeVisible();
  await page.waitForTimeout(800);
  expect(calls.search).toBe(searches);

  // Added: the dialog stays, with where it went, and an empty search for the next one.
  await add.getByRole("button", { name: /RLP 9399/ }).click();
  await add.getByRole("button", { name: "Add record" }).click();
  await expect(add.getByText("Added “Waltz For Debby” in Bench, column 1. Just put it in: 1 move.")).toBeVisible();
  // The line names a Discogs release: its attribution links to it.
  await expect(add.getByRole("link", { name: "Data provided by Discogs" })).toHaveAttribute("href", "https://www.discogs.com/release/900001");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(add.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(page.getByText("Record added. Just put it in: 1 move.")).toBeAttached();
  await page.screenshot({ path: `test-results/add-in-a-row-${testInfo.project.name}.png` });

  // The next record, right here; then Undo takes it out again.
  await search.fill("maiden voyage");
  await add.getByRole("button", { name: /Maiden Voyage/ }).click();
  await add.getByRole("button", { name: "Add record" }).click();
  await expect(add.getByText("Added “Maiden Voyage” in Bench, column 1. Just put it in: 1 move.")).toBeVisible();
  await expect(page.getByText("4 records, sorted by artist", { exact: false })).toBeAttached();
  // Pressed with the keyboard, Undo goes once it's done: focus stays in the dialog, on the search for the next record.
  await add.getByRole("button", { name: "Undo" }).press("Enter");
  await expect(add.getByText("Undone: “Maiden Voyage” is off your shelf, and everything is back where it was.")).toBeVisible();
  await expect(search).toBeFocused();
  await expect(page.getByText("3 records, sorted by artist", { exact: false })).toBeAttached();

  // Another edition of a record already on the shelf is flagged, and Show it opens that copy.
  await search.fill("kind of blue");
  await add.getByRole("button", { name: /CK 64935/ }).click();
  await expect(add.getByText("You already have “Kind Of Blue” by Miles Davis (maybe another edition), in Bench, column 1. Add it only if it's another copy.")).toBeVisible();
  await add.getByRole("button", { name: "Show it" }).click();
  await expect(add).toHaveCount(0);
  await expect(recordCard(page).getByRole("heading", { name: "Kind Of Blue" })).toBeVisible();
  if (testInfo.project.name === "mobile") await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();

  // Done after adding marks the last record added on the map (and, on larger screens, opens its card).
  await open.click();
  await search.fill("waltz");
  await add.getByRole("button", { name: /OJC20 210-1/ }).click();
  await add.getByRole("button", { name: "Add record" }).click();
  await expect(add.getByText(/^Added “Waltz For Debby”/)).toBeVisible();
  await add.getByRole("button", { name: "Done" }).click();
  await expect(add).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(page.locator('[data-map] [data-found="true"]')).toHaveCount(1);
  if (testInfo.project.name === "desktop") await expect(recordCard(page).getByRole("heading", { name: "Waltz For Debby" })).toBeVisible();
  else await expect(page.getByRole("dialog")).toHaveCount(0);
  // The page's notice says its one move right away: no "See the moves" for a list of one.
  const notice = page.getByRole("status").filter({ hasText: "Record added. Just put it in: 1 move." });
  await expect(notice.getByText("Bill Evans Trio, Waltz For Debby: goes in Bench, column 1", { exact: true })).toBeVisible();
  await expect(notice.getByRole("button", { name: "See the moves" })).toHaveCount(0);
  await expect(notice.getByRole("link", { name: "Data provided by Discogs" })).toHaveAttribute("href", "https://www.discogs.com/release/900002");

  // The notice's Undo with the keyboard: focus stays in the notice, on its ✕; dismissed, it goes to the map's tab under it.
  await notice.getByRole("button", { name: "Undo" }).press("Enter");
  const undone = page.getByRole("status").filter({ hasText: "Undone: “Waltz For Debby” is off your shelf, and everything is back where it was." });
  await expect(undone.getByRole("button", { name: "Dismiss" })).toBeFocused();
  await undone.getByRole("button", { name: "Dismiss" }).press("Enter");
  await expect(undone).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Map", exact: true })).toBeFocused();
});

test("a full shelf: adding names what would fall off, offers to make room first, and says what really happened", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { cols: 1, capacity: 2, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  const evans = hit(910_001, "Bill Evans", "Sunday At The Village Vanguard");
  const shorter = hit(910_002, "Wayne Shorter", "Speak No Evil", { label: "Blue Note" });
  await discogs(page, [evans, shorter]);
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  await add.getByRole("searchbox").fill("jazz");

  // It sorts first: the last record would fall off. Making room is the main button; adding stays possible.
  await add.getByRole("button", { name: /Bill Evans/ }).click();
  await expect(add.getByText("Adding it pushes “Kind Of Blue” off your shelves.")).toBeVisible();
  await expect(add.getByText("Miles Davis, Kind Of Blue: from Bench, off the shelves (no room)")).toBeVisible();
  await expect(add.getByText("Bill Evans, Sunday At The Village Vanguard: goes in Bench")).toBeVisible();
  await expect(add.getByRole("button", { name: "Make the shelf bigger" })).toHaveClass(/bg-ink/);
  await expect(add.getByRole("button", { name: "Add record" })).toHaveCount(0);
  await add.getByRole("button", { name: "Add it anyway" }).click();
  await expect(add.getByText("Added “Sunday At The Village Vanguard” in Bench. “Kind Of Blue” no longer fits on your shelves.")).toBeVisible();
  await expect(page.getByText("Record added. “Kind Of Blue” no longer fits on your shelves.")).toBeAttached();
  // The page's notice names the record pushed off: its attribution links to that release.
  const pushedNotice = page.getByRole("status").filter({ hasText: "Record added. “Kind Of Blue” no longer fits on your shelves." });
  await expect(pushedNotice.getByRole("link", { name: "Data provided by Discogs" })).toHaveAttribute("href", "https://www.discogs.com/release/500001");
  await add.getByRole("button", { name: "See the moves" }).click();
  await expect(add.getByRole("listitem").filter({ hasText: "Miles Davis, Kind Of Blue: from Bench, off the shelves (no room)" })).toBeVisible();
  const offTheShelf = page.getByText("1 record isn't on the shelf because it doesn't fit.", { exact: false });
  await expect(offTheShelf).toBeAttached();

  // Undo takes it out again, and the record it pushed off goes back where it was: there's room for it again.
  await add.getByRole("button", { name: "Undo" }).click();
  await expect(add.getByText("Undone: “Sunday At The Village Vanguard” is off your shelf, and everything is back where it was.")).toBeVisible();
  await expect(add.getByRole("link", { name: "Data provided by Discogs" })).toHaveAttribute("href", "https://www.discogs.com/release/910001");
  await expect(offTheShelf).toHaveCount(0);
  await expect(page.getByText("2 records, sorted by artist", { exact: false })).toBeAttached();

  // It sorts last: no room for it at all, and nothing says "1 move".
  await add.getByRole("searchbox").fill("jazz");
  await add.getByRole("button", { name: /Wayne Shorter/ }).click();
  await expect(add.getByText("Your shelves are full: there's no room for it anywhere.")).toBeVisible();
  await add.getByRole("button", { name: "Add it anyway" }).click();
  await expect(add.getByText("Added “Speak No Evil”, but it isn't on the shelf: there's no room.")).toBeVisible();
  await expect(page.getByText("Record added, but it isn't on the shelf: there's no room. Make a shelf bigger in Shelves & order to place it.")).toBeAttached();
  await expect(page.getByText("1 move", { exact: false })).toHaveCount(0);
});

test("“Add a new record”, opened again once a bigger shelf is generated, gives focus to its button when it closes", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { cols: 1, capacity: 2, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  await discogs(page, [hit(910_001, "Bill Evans", "Sunday At The Village Vanguard")]);
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().press("Enter");
  const add = page.getByRole("dialog", { name: "Add a new record" });
  await add.getByRole("searchbox").fill("jazz");
  await add.getByRole("button", { name: /Bill Evans/ }).press("Enter");
  await add.getByRole("button", { name: "Make the shelf bigger" }).press("Enter");
  // Shelves & order names the record waiting for the shelf, with its Discogs attribution.
  const ready = page.getByRole("status").filter({ hasText: "“Sunday At The Village Vanguard” opens again so you can add it." });
  await expect(ready.getByRole("link", { name: "Data provided by Discogs" })).toHaveAttribute("href", "https://www.discogs.com/release/910001");
  await page.getByRole("button", { name: "Generate map" }).press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).press("Enter");
  // It opens again by itself, with the record that was waiting: the button that opened it the first time is gone.
  await expect(add.getByText("Sunday At The Village Vanguard").first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(add).toHaveCount(0);
  await expect(page.getByRole("button", { name: "+ Add a new record" })).toBeFocused();
});

test("a record whose Discogs copy got old while it waited is fetched again before it's added, and one too old to show isn't shown", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  await page.route("**/api/discogs/search**", (route) => route.fulfill({ json: { results: [waltz, maiden] } }));
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));
  // The first copy of Waltz For Debby is twenty minutes old, and Maiden Voyage's seven hours. Asked again, Waltz For
  // Debby comes back as Discogs has it now; Maiden Voyage can't be fetched.
  const asked: number[] = [];
  await page.route(/\/api\/discogs\/release\?id=/, (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("id"));
    asked.push(id);
    const { country: _country, catno: _catno, ...record } = id === waltz.discogs_release_id ? waltz : maiden;
    void [_country, _catno];
    if (asked.filter((x) => x === id).length === 1) {
      const age = id === waltz.discogs_release_id ? 20 * 60 * 1000 : 7 * 60 * 60 * 1000;
      return route.fulfill({ json: { record, fetchedAt: new Date(Date.now() - age).toISOString() } });
    }
    if (id === maiden.discogs_release_id) return route.fulfill({ status: 503, json: { code: "discogs_busy", retryAfterMs: 5000 } });
    return route.fulfill({ json: { record: { ...record, title: "Waltz For Debby (Remastered)" }, fetchedAt: new Date().toISOString() } });
  });
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });

  // Too old to store: fetched again on Add, and added as Discogs has it now.
  await add.getByRole("searchbox").fill("waltz");
  await add.getByRole("button", { name: /RLP 9399/ }).click();
  await expect(add.getByRole("heading", { name: /It goes in Bench, column 1/ })).toBeVisible();
  await add.getByRole("button", { name: "Add record" }).click();
  await expect(add.getByText("Added “Waltz For Debby (Remastered)” in Bench, column 1. Just put it in: 1 move.")).toBeVisible();
  expect(asked).toEqual([waltz.discogs_release_id, waltz.discogs_release_id]);

  // Too old even to show: it never stays on screen, and the dialog asks to search again; nothing is added.
  await add.getByRole("searchbox").fill("maiden");
  await add.getByRole("button", { name: /Maiden Voyage/ }).click();
  await expect(add.getByRole("status").filter({ hasText: "What you found on Discogs was more than six hours old, so it was cleared. Search again." })).toBeVisible();
  await expect(add.getByRole("heading", { name: /It goes in/ })).toHaveCount(0);
  await expect(add.getByRole("button", { name: "Add record" })).toBeDisabled();
  expect(asked.slice(2)).toEqual([maiden.discogs_release_id]);
  await expect(page.getByText("3 records, sorted by artist", { exact: false })).toBeAttached();
});

test("a record added from its search result, when its release can't be fetched, keeps the time the server said Discogs answered", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  // The search answered three minutes ago by the server's clock; the release can't be fetched right now.
  const searchedAt = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  await page.route("**/api/discogs/search**", (route) => route.fulfill({ json: { results: [waltz], fetchedAt: searchedAt } }));
  await page.route(/\/api\/discogs\/release\?id=/, (route) => route.fulfill({ status: 502, json: { code: "discogs_down" } }));
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  await add.getByRole("searchbox").fill("waltz");
  await add.getByRole("button", { name: /RLP 9399/ }).click();
  await expect(add.getByText("Showing the search result's data.", { exact: false })).toBeVisible();
  await add.getByRole("button", { name: "Add record" }).click();
  await expect(add.getByText(/^Added “Waltz For Debby”/)).toBeVisible();
  // Stored with the server's time for its data, not this device's.
  const stored = await page.evaluate(() => (JSON.parse(localStorage.getItem("ro:local-v1")!) as { records: Array<{ discogs_release_id: number; synced_at?: string }> }).records.find((r) => r.discogs_release_id === 900_001)?.synced_at);
  expect(stored).toBe(searchedAt);
});

test("on a device whose clock runs a day ahead, a search result whose release can't be fetched isn't added with a time in the future", async ({ page }) => {
  test.setTimeout(120_000);
  const DAY = 24 * 60 * 60 * 1000;
  const deviceNow = Date.now() + DAY;
  await page.clock.install({ time: deviceNow });
  // The demo saved by this device, by its clock.
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]], fetchedAt: new Date(deviceNow).toISOString() });
  await page.route("**/api/discogs/search**", (route) => route.fulfill({ json: { results: [waltz], fetchedAt: new Date().toISOString() }, headers: serverDate() }));
  await page.route(/\/api\/discogs\/release\?id=/, (route) => route.fulfill({ status: 502, json: { code: "discogs_down" } }));
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  await add.getByRole("searchbox").fill("waltz");
  // Shown: by the server's clock the results are fresh, whatever this device's says.
  await add.getByRole("button", { name: /RLP 9399/ }).click();
  await expect(add.getByText("Showing the search result's data.", { exact: false })).toBeVisible();
  await add.getByRole("button", { name: "Add record" }).click();
  // By the device's clock the search is a day old, and the release still can't be fetched: nothing is stored.
  await expect(add.getByRole("alert").filter({ hasText: "Couldn't get this record's current data from Discogs, so it wasn't added. Try again in a minute." })).toBeVisible();
  await expect(page.getByText("2 records, sorted by artist", { exact: false })).toBeAttached();
});

test("a screen reader hears how the Discogs search went: searching, how many releases came back, or none", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  await page.route("**/api/discogs/search**", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q");
    await new Promise((r) => setTimeout(r, 600));
    await route.fulfill({ json: { results: q === "zzzz" ? [] : [waltz, maiden], fetchedAt: new Date().toISOString() } }).catch(() => {});
  });
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  // One live line under the field, there before anything is said in it.
  const line = add.getByRole("status");
  await expect(line).toHaveCount(1);
  await expect(line).toHaveText("");

  await add.getByRole("searchbox").fill("bill");
  await expect(line).toHaveText("Searching Discogs…");
  // The list shows the releases; the line only says how many, to screen readers.
  await expect(line).toHaveText("2 results");
  await expect(line).toHaveClass(/sr-only/);
  await expect(add.getByRole("button", { name: /Maiden Voyage/ })).toBeVisible();

  await add.getByRole("searchbox").fill("zzzz");
  await expect(line).toHaveText("No releases match. Try the artist and the title.");
  await expect(line).toBeVisible();
  await expect(line).not.toHaveClass(/sr-only/);
});

const EXPIRED = "What you found on Discogs was more than six hours old, so it was cleared. Search again.";

/** The browser demo's own refresh, due once its copy is six hours old: refused here, so it keeps the shelf as it is. */
const noDemoRefresh = (page: Page) => page.route("**/api/demo**", (route) => route.fulfill({ status: 503, json: { code: "discogs_busy" } }));

test("nothing from Discogs stays in the dialog past six hours: the results and the chosen record go, and it asks to search again", async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install();
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  await discogs(page, [waltz, maiden]);
  await noDemoRefresh(page);
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  const search = add.getByRole("searchbox");
  const note = add.getByRole("status").filter({ hasText: EXPIRED });

  // The results stay while they're fresh; the laptop sleeps for six hours with them open, and they're gone.
  await search.fill("waltz");
  await expect(add.getByRole("button", { name: /RLP 9399/ })).toBeVisible();
  await page.clock.fastForward("05:50:00");
  await expect(add.getByRole("button", { name: /RLP 9399/ })).toBeVisible();
  await page.clock.fastForward("00:11:00");
  await expect(note).toBeVisible();
  await expect(add.getByRole("button", { name: /RLP 9399/ })).toHaveCount(0);
  await expect(add.getByRole("link", { name: "Data provided by Discogs" })).toHaveCount(0);
  await expect(search).toHaveValue("");

  // Typing searches again, and the note goes. A chosen record goes the same way.
  await search.fill("maiden");
  await expect(note).toHaveCount(0);
  await add.getByRole("button", { name: /Maiden Voyage/ }).click();
  await expect(add.getByRole("heading", { name: /It goes in Bench/ })).toBeVisible();
  await page.clock.fastForward("06:01:00");
  await expect(note).toBeVisible();
  await expect(add.getByRole("heading", { name: /It goes in Bench/ })).toHaveCount(0);
  await expect(add.getByText("Maiden Voyage")).toHaveCount(0);

  // The line about a record just added goes too.
  await search.fill("waltz");
  await add.getByRole("button", { name: /RLP 9399/ }).click();
  await add.getByRole("button", { name: "Add record" }).click();
  await expect(add.getByText(/^Added “Waltz For Debby”/)).toBeVisible();
  await page.clock.fastForward("06:01:00");
  await expect(add.getByText(/^Added “Waltz For Debby”/)).toHaveCount(0);

  // A search that found nothing showed nothing from Discogs: it stays as it was.
  await page.route("**/api/discogs/search?q=zzzz", (route) => route.fulfill({ json: { results: [], fetchedAt: new Date().toISOString() }, headers: serverDate() }));
  await search.fill("zzzz");
  const none = add.getByText("No releases match. Try the artist and the title.");
  await expect(none).toBeVisible();
  await page.clock.fastForward("06:01:00");
  await expect(none).toBeVisible();
  await expect(search).toHaveValue("zzzz");
});

test("a record that waited more than six hours for its shelf isn't shown again: Shelves & order drops its title, and Add asks to search again", async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install();
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  await discogs(page, [soWhat]);
  await noDemoRefresh(page);
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().press("Enter");
  const add = page.getByRole("dialog", { name: "Add a new record" });
  await add.getByRole("searchbox").fill("so what");
  await add.getByRole("button", { name: /So What/ }).press("Enter");
  await add.getByRole("button", { name: "Add a singles shelf" }).press("Enter");
  const banner = page.locator("#prepared-shelf");
  await expect(banner).toContainText("“So What” opens again so you can add it.");
  await expect(banner.getByRole("link", { name: "Data provided by Discogs" })).toBeVisible();

  // Shelves & order stays open overnight.
  await page.clock.fastForward("06:01:00");
  await expect(banner).toHaveText("Your new shelf is open here. Adjust it if you need to, then generate the map.");
  await expect(banner.getByRole("link", { name: "Data provided by Discogs" })).toHaveCount(0);

  await page.getByRole("button", { name: "Generate map" }).press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).press("Enter");
  await expect(add.getByRole("status").filter({ hasText: EXPIRED })).toBeVisible({ timeout: 30_000 });
  await expect(add.getByRole("searchbox")).toHaveValue("");
  await expect(add.getByText("So What")).toHaveCount(0);
});

test("removing a record added by hand gives keyboard focus to the search next to the map, and to its compartment on a phone", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page, { cols: 2, capacity: 10, records: [["John Coltrane", "A Love Supreme"], ["Miles Davis", "Kind Of Blue"]] });
  await discogs(page, [maiden]);
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Add a new record" }).first().press("Enter");
  const add = page.getByRole("dialog", { name: "Add a new record" });
  await add.getByRole("searchbox").fill("maiden voyage");
  await add.getByRole("button", { name: /Maiden Voyage/ }).press("Enter");
  // Pressing a key doesn't wait like a click does: Add record waits for the release, and Enter on it before then does nothing.
  const addRecord = add.getByRole("button", { name: "Add record" });
  await expect(addRecord).toBeEnabled();
  await addRecord.press("Enter");
  await expect(add.getByText(/^Added “Maiden Voyage”/)).toBeVisible();
  await add.getByRole("button", { name: "Show it" }).press("Enter");
  const card = recordCard(page);
  await expect(card.getByRole("heading", { name: "Maiden Voyage" })).toBeVisible();

  // The question takes focus on its Cancel (the safe answer); "Remove it" is pressed from there.
  await card.getByRole("button", { name: "Remove from my collection" }).press("Enter");
  await expect(card.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(card.getByRole("button", { name: "Remove it" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("“Maiden Voyage” is off your shelf. Nothing else moved, and nothing changed on Discogs.")).toBeVisible();
  await expect(card).toHaveCount(0);
  if (testInfo.project.name === "desktop") await expect(page.getByRole("combobox", { name: "Search for an artist or a title in your collection" })).toBeFocused();
  else await expect(page.locator(":focus")).toHaveAttribute("aria-label", /Open the compartment$/);
});
