import { expect, test } from "./fixtures";

/**
 * Switching collections without an account: what was asked for before a
 * sign-up that was closed doesn't come back later as a question.
 */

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
