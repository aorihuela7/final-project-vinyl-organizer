import { expect, skipTour, test } from "./fixtures";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { ensureTestUser, openSession, supabaseAs } from "../scripts/lib/clerk-test";

test.describe.configure({ mode: "serial" });

function newAccount(tag: string) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { email: `e2e-${tag}-${id}+clerk_test@example.com`, password: `Shelf-${id}-Vinyl!42` };
}

test("the demo built without an account is saved when the visitor signs up", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(180_000);
  await setupClerkTestingToken({ page });
  await page.goto("/app?start=demo");
  await expect(page.getByRole("region", { name: "Living room" })).toBeVisible({ timeout: 60_000 });

  // Change something locally: unblock a compartment and regenerate.
  await page.getByRole("button", { name: "Shelves & order" }).click();
  await page.getByRole("article", { name: "Living room" }).getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: /row 2, column 2: blocked/ }).click();
  await page.getByRole("button", { name: "Generate map" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).click();
  await expect(page.getByText(/Map updated/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Living room" }).getByText("Blocked")).toHaveCount(1);

  // Add a purchase in the browser demo, before having an account.
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: "+ Add a new record" }).click();
  await page.getByRole("dialog").getByRole("searchbox").fill("Kind of Blue Miles Davis");
  await page.getByRole("dialog").getByRole("button", { name: /Miles Davis/ }).first().click({ timeout: 30_000 });
  await page.getByRole("dialog").getByRole("button", { name: "Add record" }).click();
  await expect(page.getByText(/^Record added/)).toBeVisible({ timeout: 30_000 });
  // The dialog stays open for the next record; Escape closes it.
  await expect(page.getByRole("dialog").getByText(/^Added “/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const account = newAccount("save");
  await page.getByRole("button", { name: "Sign up to save" }).click();
  await page.locator("input[name=emailAddress]").fill(account.email);
  await page.locator("input[name=password]").fill(account.password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(page.getByText("Your demo shelf is saved to your account.")).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("region", { name: "Living room" }).getByText("Blocked")).toHaveCount(1);
  await expect(page.getByText(/lives only in this browser/)).toHaveCount(0);
  // The record added before signing up came along, on the shelf.
  await page.getByLabel("Search for an artist or a title in your collection").fill("Kind of Blue");
  await expect(page.getByRole("listbox", { name: "Search results" }).getByText(/% in from the left/).first()).toBeVisible();
});

test("an import resumes after the tab is closed", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(240_000);
  const context = await browser.newContext();
  await skipTour(context);
  const page = await context.newPage();
  await setupClerkTestingToken({ page });
  const account = newAccount("resume");
  // The connection drops for one step: the import says so, tries again on its own, and goes on.
  let dropped = 0;
  await page.route("**/api/import/step", (route) => (dropped++ === 1 ? route.abort("internetdisconnected") : route.continue()));
  await page.goto("/");
  await page.getByLabel("Your Discogs username").fill("aorihuelar");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.locator("input[name=emailAddress]").fill(account.email);
  await page.locator("input[name=password]").fill(account.password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("Connection lost. Retrying…")).toBeVisible({ timeout: 60_000 });
  // Progress counts pages: Discogs' item count includes formats the app ignores.
  await expect(page.getByText(/^Page \d+ of \d+$/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Let's map your shelf")).toHaveCount(0);

  // Close the tab mid-import.
  await page.close();
  const again = await context.newPage();
  await setupClerkTestingToken({ page: again });
  await again.goto("/app");
  await expect(again.getByRole("heading", { name: "Build your shelf" })).toBeVisible({ timeout: 180_000 });
  await expect(again.getByText(/[\d,]+ records imported/)).toBeVisible();
  await context.close();
});

test("data older than 6 hours is refreshed with an 'Updating…' notice", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(180_000);
  // The demo-check test user already has the demo imported (scripts/import-check.ts).
  const email = "demo-check+clerk_test@example.com";
  const userId = await ensureTestUser(email);
  const session = await openSession(userId);
  const supabase = supabaseAs(() => session.token());
  const old = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
  const { error } = await supabase.from("collections").update({ last_synced_at: old }).eq("user_id", userId);
  expect(error).toBeNull();

  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  await expect(page.getByText(/Updating from Discogs/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Updating from Discogs/)).toHaveCount(0, { timeout: 120_000 });
  const { data } = await supabase.from("collections").select("last_synced_at").single();
  expect(new Date(data!.last_synced_at as string).getTime()).toBeGreaterThan(Date.now() - 5 * 60 * 1000);
});

test("a sync refreshes the records added by hand, and the collection is as fresh as its oldest record", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  // Refreshing goes at the import's pace, slower when other tests just used the app's Discogs budget.
  test.setTimeout(240_000);
  // An account that started from scratch nine hours ago, with records added by hand nine, eight, and two hours ago
  // (Discogs releases 1, 2, and 3): the last one isn't six hours old yet, but its data would be by the next sync.
  const email = `e2e-refresh-${Date.now().toString(36)}+clerk_test@example.com`;
  const userId = await ensureTestUser(email);
  const session = await openSession(userId);
  const supabase = supabaseAs(() => session.token());
  const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
  const { error: collectionError } = await supabase.from("collections").insert({ source: "discogs", discogs_username: "aorihuelam", last_synced_at: hoursAgo(9) });
  expect(collectionError).toBeNull();
  const stale = (id: number, h: number) => ({
    discogs_release_id: id,
    artist: "Stale artist",
    title: `Stale ${id}`,
    format_name: "Vinyl",
    format_descriptions: ["LP"],
    discogs_url: `https://www.discogs.com/release/${id}`,
    origin: "added",
    synced_at: hoursAgo(h),
  });
  const { error: recordsError } = await supabase.from("records").insert([stale(1, 9), stale(2, 8), stale(3, 2)]);
  expect(recordsError).toBeNull();

  // Opening the app syncs: the records come back as Discogs has them now, and then the collection is stamped fresh.
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  const old = (iso: unknown) => Date.parse(iso as string) < Date.now() - 5 * 60 * 1000;
  await expect
    .poll(
      async () => {
        const { data: records } = await supabase.from("records").select("title, synced_at").order("discogs_release_id");
        const { data: collection } = await supabase.from("collections").select("last_synced_at").single();
        return { stale: (records ?? []).map((r) => (r.title as string).startsWith("Stale") || old(r.synced_at)), collectionOld: old(collection?.last_synced_at) };
      },
      { timeout: 180_000 },
    )
    .toEqual({ stale: [false, false, false], collectionOld: false });
});

/**
 * An account that started from scratch, with one shelf of two compartments holding these records added by hand (each
 * refreshed from Discogs `hoursAgo` hours ago), and the collection last synced `syncedHoursAgo` hours ago.
 */
async function scratchAccount(tag: string, added: Array<{ release: number; title: string; hoursAgo: number }>, syncedHoursAgo: number) {
  const email = `e2e-${tag}-${Date.now().toString(36)}+clerk_test@example.com`;
  const userId = await ensureTestUser(email);
  const session = await openSession(userId);
  const supabase = supabaseAs(() => session.token());
  const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
  const { data: collection, error: collectionError } = await supabase
    .from("collections")
    .insert({ source: "discogs", discogs_username: "aorihuelam", last_synced_at: hoursAgo(syncedHoursAgo) })
    .select("id")
    .single();
  expect(collectionError).toBeNull();
  const { data: records, error: recordsError } = await supabase
    .from("records")
    .insert(
      added.map((r) => ({
        discogs_release_id: r.release,
        artist: "Someone",
        title: r.title,
        format_name: "Vinyl",
        format_descriptions: ["LP"],
        discogs_url: `https://www.discogs.com/release/${r.release}`,
        origin: "added",
        synced_at: hoursAgo(r.hoursAgo),
      })),
    )
    .select("id");
  expect(recordsError).toBeNull();
  const { error: setupError } = await supabase.rpc("save_setup", {
    p_furniture: [
      {
        name: "Bench",
        template: "custom",
        media: "vinyl",
        rows: 1,
        cols: 2,
        traversal: "rows",
        default_capacity: 20,
        sort_index: 0,
        section: null,
        compartments: [0, 1].map((col) => ({ row: 0, col, status: "available", capacity: null })),
      },
    ],
    p_settings: { sort_levels: ["artist"], ignore_articles: false, slack_pct: 10, thickness_by_format: false },
    p_placements: (records ?? []).map((r) => ({ record_id: r.id, sort_index: 0, row: 0, col: 0 })),
    p_event: { kind: "initial", moves: [], moved_count: added.length },
  });
  expect(setupError).toBeNull();
  return { email, supabase, collectionId: collection!.id as string, hoursAgo };
}

test("a sync takes a record added by hand off the shelf once Discogs says twice its release is gone, and says so", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(240_000);
  // Release 999999999 doesn't exist on Discogs. Release 1 does, and was refreshed half an hour ago: not asked for again.
  const { email, supabase } = await scratchAccount("gone", [{ release: 1, title: "Kept", hoursAgo: 0.5 }, { release: 999_999_999, title: "Gone", hoursAgo: 7 }], 7);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  await expect(page.getByRole("status").filter({ hasText: "A record you added is no longer on Discogs, so it left your shelf." })).toBeVisible({ timeout: 180_000 });
  const { data: records } = await supabase.from("records").select("title");
  expect((records ?? []).map((r) => r.title)).toEqual(["Kept"]);
  await expect(page.getByText("1 record, sorted by artist", { exact: false })).toBeVisible();
});

test("an import left running for hours isn't picked up: the next visit reads the collection again", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(240_000);
  const { email, supabase, collectionId, hoursAgo } = await scratchAccount("left", [{ release: 1, title: "Kept", hoursAgo: 0.5 }], 12);
  // A sync whose tab closed halfway, six hours ago: its first pages hold data that old.
  const { data: left, error } = await supabase
    .from("import_jobs")
    .insert({ collection_id: collectionId, source: "discogs", discogs_username: "aorihuelam", status: "running", next_page: 2, total_pages: 3, created_at: hoursAgo(6) })
    .select("id")
    .single();
  expect(error).toBeNull();
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  // Retired quietly, and a new sync read the collection from the start.
  await expect
    .poll(
      async () => {
        const { data: jobs } = await supabase.from("import_jobs").select("id, status, last_error").order("created_at");
        return (jobs ?? []).map((j) => (j.id === left!.id ? `left: ${j.status}, ${j.last_error}` : `new: ${j.status}`));
      },
      { timeout: 180_000 },
    )
    .toEqual(["left: error, replaced", "new: done"]);
  const { data: collection } = await supabase.from("collections").select("last_synced_at").single();
  expect(Date.now() - Date.parse(collection!.last_synced_at as string)).toBeLessThan(60 * 60 * 1000);
  await expect(page.getByRole("status").filter({ hasText: "Couldn't update" })).toHaveCount(0);
});

test("a typo in the Discogs username explains the problem and lets you fix it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Runs once, on a phone.");
  test.setTimeout(120_000);
  await setupClerkTestingToken({ page });
  const account = newAccount("typo");
  await page.goto("/");
  await page.getByLabel("Your Discogs username").fill("no-such-user-zz9x");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.locator("input[name=emailAddress]").fill(account.email);
  await page.locator("input[name=password]").fill(account.password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText(`We couldn't find the Discogs user “no-such-user-zz9x”. Check the spelling.`)).toBeVisible({ timeout: 60_000 });
  // By role: the landing page, kept hidden after the move to the app, has a field with the same name.
  await expect(page.getByRole("combobox", { name: "Your Discogs username" })).toHaveValue("no-such-user-zz9x");
  // After a reload it still explains it, instead of showing an empty shelf.
  await page.reload();
  await expect(page.getByText(/couldn't find the Discogs user/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Build your shelf" })).toHaveCount(0);
});

test("a demo account imports its own Discogs collection: a typo changes nothing, a real one replaces the demo", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(300_000);
  const email = `e2e-replace-${Date.now().toString(36)}+clerk_test@example.com`;
  const userId = await ensureTestUser(email);
  const session = await openSession(userId);
  const supabase = supabaseAs(() => session.token());

  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app?start=demo");
  await expect(page.getByRole("region", { name: "Living room" })).toBeVisible({ timeout: 90_000 });

  // A typo: the demo stays as it was.
  await page.getByRole("button", { name: "Shelves & order" }).click();
  await expect(page.getByText(/The demo collection: [\d,]+ records/)).toBeVisible();
  const { count: shelvesBefore } = await supabase.from("furniture").select("id", { count: "exact", head: true });
  await page.getByLabel("Import your own collection from Discogs instead").fill("no-such-user-zz9x");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Replace my collection" }).click();
  await expect(page.getByText(/(We couldn't find the Discogs user|Couldn't import) .no-such-user-zz9x.*Your current collection didn't change\./)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/The demo collection: [\d,]+ records/)).toBeVisible();
  const { count: shelvesAfterTypo } = await supabase.from("furniture").select("id", { count: "exact", head: true });
  expect(shelvesAfterTypo).toBe(shelvesBefore);
  expect(shelvesBefore).toBeGreaterThanOrEqual(2);

  // The real collection replaces the demo and its shelves.
  await page.getByLabel("Import your own collection from Discogs instead").fill("aorihuelar");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText(/Your [\d,]+ records and your shelves are replaced/)).toBeVisible();
  await page.getByRole("button", { name: "Replace my collection" }).click();
  await expect(page.getByRole("heading", { name: "Build your shelf" })).toBeVisible({ timeout: 240_000 });
  const imported = page.getByText(/[\d,]+ records imported/);
  await expect(imported).toBeVisible();
  const shownCount = Number((await imported.textContent())?.match(/([\d,]+) records imported/)?.[1].replace(/,/g, ""));
  await expect(page.getByText(/The Discogs collection of .aorihuelar. replaced the previous one\. Build your shelf for it\./)).toBeVisible();

  const { data: collection } = await supabase.from("collections").select("source, discogs_username").single();
  expect(collection).toEqual({ source: "discogs", discogs_username: "aorihuelar" });
  const { count: shelves } = await supabase.from("furniture").select("id", { count: "exact", head: true });
  expect(shelves).toBe(0);
  // Every record is imported; the app shows the ones that go on a shelf (cassettes and other formats are ignored).
  const { count: records } = await supabase.from("records").select("id", { count: "exact", head: true }).neq("format_group", "other");
  expect(records).toBe(shownCount);
});
