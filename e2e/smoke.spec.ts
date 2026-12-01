import { expect, test } from "./fixtures";

test("home page shows the pitch, the demo entry, and the Discogs notice", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Try the demo collection" })).toBeVisible();
  await expect(page.getByText("is not affiliated with, sponsored or endorsed by Discogs")).toBeVisible();
});

test("sign-up page renders the Clerk form", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.locator("input[name=emailAddress]")).toBeVisible();
  await expect(page.locator("input[name=password]")).toBeVisible();
});

test("a page that doesn't exist says so, in the tab too, and in the visitor's language", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
  await expect(page).toHaveTitle("This page doesn't exist – Record Organizer");
  await page.context().addCookies([{ name: "locale", value: "es", url: "http://localhost:3000" }]);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Esta página no existe" })).toBeVisible();
  await expect(page).toHaveTitle("Esta página no existe – Record Organizer");
});
