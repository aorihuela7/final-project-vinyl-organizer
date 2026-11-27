import type { Page } from "@playwright/test";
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
  await page.evaluate(() => localStorage.setItem("ro:pending-import", JSON.stringify({ username: "wooda", at: Date.now() - 31 * 60_000, confirmed: false })));
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("Your Discogs username (the collection must be public)")).toHaveValue("");
  expect(await page.evaluate(pending)).toBeNull();

  // Asked for on the landing page a moment ago, then the sign-up was closed: the next page drops it.
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("ro:pending-import", JSON.stringify({ username: "wooda", at: Date.now(), confirmed: false })));
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(pending), { timeout: 30_000 }).toBeNull();
});

async function takeOut(page: Page, nth: number) {
  await page.getByLabel("Search for an artist or a title in your collection").fill("a");
  await page.getByRole("listbox", { name: "Search results" }).getByRole("option").nth(nth).click();
  const card = recordCard(page);
  await card.getByRole("button", { name: "Take it out…" }).click();
  await card.getByRole("button", { name: "Gig bag" }).click();
  await expect(card.getByText("Out of the shelf: in Gig bag.")).toBeVisible();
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
  await expect(other.getByText("1 record out of the shelf")).toBeVisible();
  // The other tab takes out another one: neither change is lost.
  await takeOut(other, 1);
  await expect(other.getByText("2 records out of the shelf")).toBeVisible();
  await expect(page.getByText("2 records out of the shelf")).toBeVisible();
  await page.reload();
  await expect(page.getByText("2 records out of the shelf")).toBeVisible({ timeout: 60_000 });
});
