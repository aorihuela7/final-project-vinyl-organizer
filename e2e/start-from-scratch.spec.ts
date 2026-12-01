import type { Page } from "@playwright/test";
import { clerk } from "@clerk/testing/playwright";
import { ZERO_START } from "../src/lib/config";
import { ensureTestUser } from "../scripts/lib/clerk-test";
import { expect, skipTour, test } from "./fixtures";

/** For people without a Discogs collection: public ones to try, and starting from scratch. */
test("focusing the username field lists public collections with their size from Discogs", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  const field = page.getByRole("combobox", { name: "Your Discogs username" });
  await field.click();
  const list = page.getByRole("listbox", { name: "No Discogs account? Try a public collection" });
  await expect(list).toBeVisible({ timeout: 30_000 });
  const first = list.getByRole("option").first();
  await expect(first).toHaveText(/^[a-z0-9]+ \(\d[\d,]* records?, .+\)$/, { timeout: 30_000 });
  const username = (await first.locator(".font-semibold").innerText()).trim();
  await first.hover();
  await expect(page.getByRole("link", { name: "Data provided by Discogs" })).toHaveAttribute("href", `https://www.discogs.com/user/${username}/collection`);
  await page.screenshot({ path: `test-results/samples-${test.info().project.name}.png` });
  await first.click();
  await expect(field).toHaveValue(username);
  await expect(list).toHaveCount(0);

  // Typing narrows the list; Escape closes it.
  await field.fill("w");
  await expect(list.getByRole("option")).not.toHaveCount(0);
  for (const option of await list.getByRole("option").all()) await expect(option).toHaveText(/^w/);
  await field.press("Escape");
  await expect(list).toHaveCount(0);
});

async function signInAndStartFromScratch(page: Page, tag: string) {
  const email = `e2e-${tag}-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  await page.getByRole("button", { name: "Start from scratch" }).click();
  await expect(page.getByRole("heading", { name: "Build your shelf" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Your collection is empty for now.", { exact: false })).toBeVisible();
  await expect(page.getByText("Started from scratch: 0 records added by hand.")).toBeVisible();
  // The empty Discogs account behind it never shows.
  await expect(page.locator("body")).not.toContainText(ZERO_START.username);
}

test("start from scratch: an empty collection, and records added by hand stay in their account", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(300_000);

  // Person A starts from scratch, builds a shelf, and adds a record.
  const first = await browser.newContext();
  await skipTour(first);
  const a = await first.newPage();
  await signInAndStartFromScratch(a, "scratch-a");
  await a.getByRole("button", { name: "Generate map" }).click();
  const confirm = a.getByRole("dialog").getByRole("button", { name: "Generate" });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(a.getByText("Your shelf is empty.", { exact: false })).toBeVisible({ timeout: 60_000 });
  await a.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = a.getByRole("dialog");
  // Started from scratch: the search doesn't assume a purchase, and nothing mentions a Discogs collection.
  await expect(add.getByText("Search for a record you own or just bought, by artist and title.")).toBeVisible();
  await expect(add.getByText("Discogs collection", { exact: false })).toHaveCount(0);
  await add.getByRole("searchbox").fill("Kind of Blue Miles Davis");
  await add.getByRole("button", { name: /Miles Davis/ }).first().click({ timeout: 30_000 });
  await expect(add.getByText(/It goes in/)).toBeVisible({ timeout: 30_000 });
  await add.getByRole("button", { name: "Add record" }).click();
  await expect(a.getByText(/^Record added/)).toBeVisible({ timeout: 30_000 });
  await a.reload();
  await expect(a.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await a.getByLabel("Search for an artist or a title in your collection").fill("Kind of Blue");
  await expect(a.getByRole("listbox", { name: "Search results" }).getByText(/% in from the left/).first()).toBeVisible();
  await expect(a.getByText("Your shelf is empty.", { exact: false })).toHaveCount(0);

  // The same record again: the app says where it already is.
  await a.getByRole("button", { name: "+ Add a new record" }).first().click();
  const again = a.getByRole("dialog");
  await again.getByRole("searchbox").fill("Kind of Blue Miles Davis");
  await again.getByRole("button", { name: /Miles Davis/ }).first().click({ timeout: 30_000 });
  await expect(again.getByText(/You already have this record/)).toBeVisible({ timeout: 30_000 });
  await again.getByRole("button", { name: "Close" }).click();

  // Undo right after adding puts everything back.
  await a.getByRole("button", { name: "+ Add a new record" }).first().click();
  const another = a.getByRole("dialog");
  await another.getByRole("searchbox").fill("Blue Train John Coltrane");
  await another.getByRole("button", { name: /Coltrane/ }).first().click({ timeout: 30_000 });
  await expect(another.getByRole("button", { name: "Add record" })).toBeEnabled({ timeout: 30_000 });
  await another.getByRole("button", { name: "Add record" }).click();
  await expect(a.getByText("2 records, sorted by artist", { exact: false })).toBeVisible({ timeout: 30_000 });
  // The dialog stays open for the next record, with Undo right there.
  await another.getByRole("button", { name: "Undo" }).click();
  await expect(another.getByText(/^Undone:/)).toBeVisible({ timeout: 30_000 });
  await another.getByRole("button", { name: "Done" }).click();
  await expect(a.getByText(/^Undone:/)).toBeVisible();
  await expect(a.getByText("1 record, sorted by artist", { exact: false })).toBeVisible();

  // A record added by hand can be removed from its card.
  await a.getByLabel("Search for an artist or a title in your collection").fill("Kind of Blue");
  await a.getByRole("listbox", { name: "Search results" }).getByRole("option").first().click();
  await a.locator("[data-record-card]").getByRole("button", { name: "Remove from my collection" }).click();
  await expect(a.getByText(/^Remove “.+” from your collection\? Its place on the shelf is left free\.$/)).toBeVisible();
  await a.getByRole("button", { name: "Remove it" }).click();
  await expect(a.getByText(/^“.+” is off your shelf\. Nothing else moved\.$/)).toBeVisible({ timeout: 30_000 });
  await expect(a.getByText("0 records, sorted by artist", { exact: false })).toBeVisible();
  await a.reload();
  await expect(a.getByText("Your shelf is empty.", { exact: false })).toBeVisible({ timeout: 60_000 });

  // Add it back, so the next step has something to replace.
  await a.getByRole("button", { name: "+ Add a new record" }).first().click();
  const back = a.getByRole("dialog");
  await back.getByRole("searchbox").fill("Kind of Blue Miles Davis");
  await back.getByRole("button", { name: /Miles Davis/ }).first().click({ timeout: 30_000 });
  await expect(back.getByRole("button", { name: "Add record" })).toBeEnabled({ timeout: 30_000 });
  await back.getByRole("button", { name: "Add record" }).click();
  await expect(a.getByText("1 record, sorted by artist", { exact: false })).toBeVisible({ timeout: 30_000 });
  await back.getByRole("button", { name: "Done" }).click();

  // Choosing the demo from the landing page asks before replacing what they built.
  await a.goto("/app?start=demo");
  const demoQuestion = a.getByRole("heading", { name: "Replace your collection with the demo collection?" });
  await expect(demoQuestion).toBeVisible({ timeout: 60_000 });
  await expect(
    a.getByText("Your 1 record added by hand and your shelves are deleted, and this can't be undone. The demo comes with its own shelves."),
  ).toBeVisible();
  await expect(a.getByText("Nothing changes on Discogs", { exact: false })).toHaveCount(0);
  // ?start=demo is answered once: it leaves the address, so a reload doesn't ask again.
  expect(new URL(a.url()).search).toBe("");
  await a.getByRole("button", { name: "Keep my collection" }).click();
  await expect(a.locator("[data-map]")).toBeVisible();
  await expect(a.getByText("1 record, sorted by artist")).toBeVisible();
  await a.reload();
  await expect(a.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await expect(demoQuestion).toHaveCount(0);

  // Another collection asked for on the landing page, confirmed, but mistyped: the shelf comes back, with the reason.
  await a.goto("/");
  await a.getByLabel("Your Discogs username").fill("no-such-user-zz9x");
  await a.getByRole("button", { name: "Import", exact: true }).click();
  await expect(a.getByRole("heading", { name: "Replace your collection with the Discogs collection of “no-such-user-zz9x”?" })).toBeVisible({ timeout: 60_000 });
  await expect(a.getByText("Nothing changes on Discogs", { exact: false })).toHaveCount(0);
  await a.getByRole("button", { name: "Replace my collection" }).click();
  // The reason names the user, so the notice doesn't say it twice.
  await expect(a.getByText(/^We couldn't find the Discogs user .no-such-user-zz9x.\. Check the spelling\. Your current collection didn't change\.$/)).toBeVisible({
    timeout: 60_000,
  });
  await expect(a.locator("[data-map]")).toBeVisible();
  await expect(a.getByText("1 record, sorted by artist")).toBeVisible();

  await a.goto("/app?start=demo");
  await a.getByRole("button", { name: "Replace my collection" }).click();
  await expect(a.getByRole("region", { name: "Living room" })).toBeVisible({ timeout: 120_000 });
  await expect(a.getByText("The demo collection replaced your previous one.")).toBeVisible();

  // Person B, on another browser, also starts from scratch: their collection is empty.
  const second = await browser.newContext();
  await skipTour(second);
  const b = await second.newPage();
  await signInAndStartFromScratch(b, "scratch-b");

  // An empty map started from scratch is a collection too: a mistyped import replaces nothing and says why,
  // and the empty shelf stays on screen after a reload (not the first screen).
  await b.getByRole("button", { name: "Generate map" }).click();
  const generate = b.getByRole("dialog").getByRole("button", { name: "Generate" });
  if (await generate.isVisible().catch(() => false)) await generate.click();
  await expect(b.getByText("Your shelf is empty.", { exact: false })).toBeVisible({ timeout: 60_000 });
  await b.getByRole("button", { name: "Shelves & order" }).click();
  await b.getByLabel("Import a different Discogs collection").fill("no-such-user-zz9y");
  await b.getByRole("button", { name: "Import", exact: true }).click();
  await expect(b.getByText("Your shelves are replaced. You'll set up your shelves again for the new collection.")).toBeVisible();
  await b.getByRole("button", { name: "Replace my collection" }).click();
  await expect(b.getByText(/(We couldn't find the Discogs user|Couldn't import) .no-such-user-zz9y.*Your current collection didn't change\./)).toBeVisible({ timeout: 60_000 });
  await expect(b.getByText("Couldn't update from Discogs", { exact: false })).toHaveCount(0);
  await b.reload();
  await expect(b.getByText("Your shelf is empty.", { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(b.getByRole("heading", { name: "Let's map your shelf" })).toHaveCount(0);

  await first.close();
  await second.close();
});

test("a full shelf grows from \"Add a new record\", and the record opens again once the map is generated", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop");
  test.setTimeout(240_000);
  const email = `e2e-grow-${Date.now().toString(36)}+clerk_test@example.com`;
  // A shelf of one compartment for one record, so it fills with two.
  await ensureTestUser(email);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  await page.getByRole("button", { name: "Start from scratch" }).click();
  await expect(page.getByRole("heading", { name: "Build your shelf" })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Records per compartment").fill("1");
  await page.getByRole("button", { name: "Generate map" }).click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: "Generate" });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  const add = async (q: string, re: RegExp) => {
    const d = page.getByRole("dialog", { name: "Add a new record" });
    // After adding, the dialog stays open with an empty search for the next record.
    if (!(await d.isVisible())) await page.getByRole("button", { name: "+ Add a new record" }).first().click();
    await d.getByRole("searchbox").fill(q);
    await d.getByRole("button", { name: re }).first().click({ timeout: 30_000 });
    return d;
  };
  let d = await add("Kind of Blue Miles Davis", /Miles Davis/);
  await expect(d.getByRole("button", { name: "Add record" })).toBeEnabled({ timeout: 30_000 });
  await d.getByRole("button", { name: "Add record" }).click();
  await expect(page.getByText("1 record, sorted", { exact: false })).toBeVisible({ timeout: 30_000 });
  d = await add("Blue Train John Coltrane", /Coltrane/);
  await expect(d.getByRole("button", { name: "Make the shelf bigger" })).toBeVisible({ timeout: 30_000 });
  await d.getByRole("button", { name: "Make the shelf bigger" }).click();
  await expect(page.getByText("Your bigger shelf is open here", { exact: false })).toBeVisible();
  await expect(page.getByText(/“Blue Train[^”]*” opens again/)).toBeVisible();
  // One cube of 1 record, 2 records plus 20%: three cubes, and the name follows.
  await expect(page.getByLabel("Name")).toHaveValue("Cube shelf 3×1");
  await page.getByRole("button", { name: "Generate map" }).click();
  const recompute = page.getByRole("dialog").getByRole("button", { name: "Recompute" });
  // A save that fails (a phone losing signal) keeps the sheet and every edit, and says so.
  await page.route("**/rest/v1/rpc/save_setup", (route) => route.abort());
  await recompute.click();
  await expect(page.getByText("Couldn't save your shelves. Your changes are still here: try again.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("TypeError", { exact: false })).toHaveCount(0);
  await page.unroute("**/rest/v1/rpc/save_setup");
  await expect(recompute).toBeEnabled();
  await recompute.click();
  const reopened = page.getByRole("dialog", { name: "Add a new record" });
  await expect(reopened.getByText("Blue Train").first()).toBeVisible({ timeout: 60_000 });
  await expect(reopened.getByRole("button", { name: "Add record" })).toBeEnabled({ timeout: 30_000 });
  await reopened.getByRole("button", { name: "Add record" }).click();
  await expect(page.getByText("2 records, sorted by artist", { exact: false })).toBeVisible({ timeout: 30_000 });
  await reopened.getByRole("button", { name: "Done" }).click();

  // A recompute can be undone, and the account keeps the map as it was.
  await page.getByRole("button", { name: "Shelves & order" }).click();
  await page.getByLabel("First by").selectOption("title");
  await page.getByRole("button", { name: "Generate map" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).click();
  await expect(page.getByText(/^Map updated/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("2 records, sorted by title", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone: the map is back to how it was.")).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(page.getByText("2 records, sorted by artist", { exact: false })).toBeVisible({ timeout: 60_000 });
});

test("records added one by one: once a compartment is full, the map suggests spreading them, once", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const email = `e2e-spread-${testInfo.project.name}-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  // Playwright answers for Discogs: this test is about the map, not the search.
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
  const releases = [release(920_001, "John Coltrane", "Blue Train"), release(920_002, "Miles Davis", "Kind Of Blue")];
  await page.route("**/api/discogs/search**", (route) => route.fulfill({ json: { results: releases.map((r) => ({ ...r, country: "US", catno: null })), fetchedAt: new Date().toISOString() } }));
  await page.route(/\/api\/discogs\/release\?id=/, (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("id"));
    return route.fulfill({ json: { record: releases.find((r) => r.discogs_release_id === id), fetchedAt: new Date().toISOString() } });
  });
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));

  await page.goto("/app");
  await page.getByRole("button", { name: "Start from scratch" }).click();
  await expect(page.getByRole("heading", { name: "Build your shelf" })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Records per compartment").fill("2");
  await page.getByRole("button", { name: "Generate map" }).click();
  // Nothing to place yet: the confirmation says the shelf waits for its first record, not "0 records will be placed".
  await expect(page.getByRole("dialog").getByText("No records yet: your shelf will be saved, ready for your first record.")).toBeVisible();
  const confirm = page.getByRole("dialog").getByRole("button", { name: "Generate" });
  // Enter, not a click: on phones the dev server's badge sits over the sheet's first button.
  if (await confirm.isVisible().catch(() => false)) await confirm.press("Enter");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  const hint = page.getByText("Adding records you already have? When you're done, “Generate map” in Shelves & order spreads them", { exact: false });
  await expect(hint).toHaveCount(0);

  // Two records, one after the other, fill the first compartment.
  await page.getByRole("button", { name: "+ Add a new record" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  for (const title of ["Blue Train", "Kind Of Blue"]) {
    await add.getByRole("searchbox").fill("jazz");
    await add.getByRole("button", { name: new RegExp(title) }).click();
    const addRecord = add.getByRole("button", { name: "Add record" });
    await expect(addRecord).toBeEnabled({ timeout: 30_000 });
    // Enter on the buttons at the bottom of the sheet: on phones the dev server's badge sits over them.
    await addRecord.press("Enter");
    await expect(add.getByText(`Added “${title}”`, { exact: false })).toBeVisible({ timeout: 30_000 });
  }
  await add.getByRole("button", { name: "Done" }).press("Enter");
  await expect(hint).toBeVisible();
  await hint.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/spread-hint-${testInfo.project.name}.png` });

  // Its button goes to Shelves & order, right to the button that lays the map out again.
  await page.getByRole("button", { name: "Go to Shelves & order" }).click();
  await expect(page.locator("[data-generate-map]")).toBeFocused();
  // Once is enough: back on the map, and after a reload, it doesn't come back.
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.locator("[data-map]")).toBeVisible();
  await expect(hint).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await expect(hint).toHaveCount(0);
});
