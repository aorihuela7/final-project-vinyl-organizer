import type { Page } from "@playwright/test";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { ensureTestUser } from "../scripts/lib/clerk-test";
import { expect, recordCard, skipTour, test } from "./fixtures";

/**
 * Without an account: the demo doesn't depend on Clerk, and what was asked
 * for before a sign-up that was closed doesn't come back later as a question.
 */

/** Clerk's script and API (its own domains), as a privacy filter or an outage would block them. */
const CLERK = /^https:\/\/[^/]*clerk[^/]*\//;

test("the demo starts even when Clerk can't load, and says signing in isn't available", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route(CLERK, (route) => route.abort());
  await page.goto("/app?start=demo");
  // Signed out for sure (no Clerk cookie): the demo doesn't wait for Clerk at all.
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Signing in isn't available right now", { exact: false })).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `test-results/no-clerk-${test.info().project.name}.png` });
});

test("without Clerk, starting from scratch and importing say why they wait, on the landing page and in the app", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route(CLERK, (route) => route.abort());
  for (const path of ["/", "/app"]) {
    await page.goto(path);
    // After a few seconds without Clerk: no sign-up can open, so nothing is kept for one or pops up later.
    await expect(page.getByText("Starting from scratch needs a free account, and signing up isn't available right now. Try again later.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Start from scratch" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
    await expect(page.getByRole("combobox", { name: "Your Discogs username" })).toHaveAccessibleDescription(
      "Importing needs a free account, and signing up isn't available right now. Try again later.",
    );
    await page.screenshot({ path: `test-results/no-clerk-start-${path === "/" ? "landing" : "app"}-${test.info().project.name}.png`, fullPage: true });
  }
  // The demo still works without an account.
  await expect(page.getByRole("button", { name: "Try the demo collection" })).toBeEnabled();
});

const pending = () => localStorage.getItem("ro:pending-import");

test("a sign-up closed after “Start from scratch” is forgotten once the visitor tries the demo", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start from scratch" }).click();
  // Clerk's sign-up opens; the visitor closes it without an account.
  await expect(page.locator("input[name=emailAddress]")).toBeVisible({ timeout: 30_000 });
  expect(JSON.parse((await page.evaluate(pending)) ?? "null")).toMatchObject({ username: "aorihuelam", confirmed: false });
  await page.keyboard.press("Escape");
  await expect(page.locator("input[name=emailAddress]")).toHaveCount(0);

  await page.getByRole("link", { name: "Try the demo collection" }).click();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  // Picking the demo dropped it, so "Sign up to save" saves the demo instead of offering to replace it.
  expect(await page.evaluate(pending)).toBeNull();
});

test("an old pending import expires, and one from an earlier page is dropped while signed out", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("ro:pending-import", JSON.stringify({ username: "wooda", at: Date.now() - 31 * 60_000, confirmed: false, nonce: "n1" })));
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("Your Discogs username")).toHaveValue("");
  expect(await page.evaluate(pending)).toBeNull();

  // Asked for on the landing page a moment ago, then the sign-up was closed: the next page drops it.
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("ro:pending-import", JSON.stringify({ username: "wooda", at: Date.now(), confirmed: false, nonce: "n1" })));
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(pending), { timeout: 30_000 }).toBeNull();
});

test("an import asked for before a sign-up that was closed never starts in the next account that signs in", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(120_000);
  // Someone types a username on a shared computer, then closes the sign-up.
  await page.goto("/");
  await page.getByRole("combobox", { name: "Your Discogs username" }).fill("wooda");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.locator("input[name=emailAddress]")).toBeVisible({ timeout: 30_000 });
  expect(JSON.parse((await page.evaluate(pending)) ?? "null")).toMatchObject({ username: "wooda" });
  await page.keyboard.press("Escape");
  await expect(page.locator("input[name=emailAddress]")).toHaveCount(0);

  // The next person signs in some other way, and opens the app: their account doesn't import “wooda”.
  const starts: unknown[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/import/start") starts.push(request.postDataJSON());
  });
  const email = `e2e-pending-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("combobox", { name: "Your Discogs username" })).toHaveValue("");
  expect(await page.evaluate(pending)).toBeNull();
  expect(starts).toEqual([]);
});

test("importing from the app's first screen signs up, then imports what was typed", async ({ page }, testInfo) => {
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
          id: "00000000-0000-4000-8000-000000000001",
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
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("combobox", { name: "Your Discogs username" }).fill("no-such-user-zz9q");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.locator("input[name=emailAddress]").fill(`e2e-samepage-${id}+clerk_test@example.com`);
  await page.locator("input[name=password]").fill(`Shelf-${id}-Vinyl!42`);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // The sign-up came back to this page with its nonce: the import it was opened for starts.
  await expect(page.getByText("We couldn't find the Discogs user “no-such-user-zz9q”. Check the spelling.")).toBeVisible({ timeout: 90_000 });
  expect(starts).toEqual([{ source: "discogs", username: "no-such-user-zz9q" }]);
  await expect(page.getByRole("combobox", { name: "Your Discogs username" })).toHaveValue("no-such-user-zz9q");
  // Answered: the address doesn't ask again on a reload.
  expect(new URL(page.url()).search).toBe("");
});

async function takeOut(page: Page, nth: number) {
  await page.getByLabel("Search for an artist or a title in your collection").fill("a");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").nth(nth).click();
  const card = recordCard(page);
  await card.getByRole("button", { name: "Take it out…" }).click();
  await card.getByRole("button", { name: "Gig bag" }).click();
  await expect(card.getByText("Out of the shelf: Gig bag.")).toBeVisible();
  // On phones the card is a sheet over the map.
  if (await page.getByRole("dialog").count()) await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();
}

test("two demo tabs keep each other's changes", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  const other = await context.newPage();
  await skipTour(other);
  await other.goto("/app");
  await expect(other.locator("[data-map]")).toBeVisible({ timeout: 60_000 });

  // One tab takes a record out: the other shows it without reloading.
  await takeOut(page, 0);
  await expect(other.getByText("1 record taken out")).toBeVisible();
  // The other tab takes out another one: neither change is lost.
  await takeOut(other, 1);
  await expect(other.getByText("2 records taken out")).toBeVisible();
  await expect(page.getByText("2 records taken out")).toBeVisible();
  await page.reload();
  await expect(page.getByText("2 records taken out")).toBeVisible({ timeout: 60_000 });
});
