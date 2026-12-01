import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Errors speak the visitor's language and fix themselves when they can: a busy
 * demo or a busy search tries again on its own, and nothing shows a server's
 * English text. In the browser demo, with Playwright answering for the server.
 */

async function inSpanish(context: BrowserContext) {
  await context.addCookies([{ name: "locale", value: "es", url: "http://localhost:3000" }]);
}

const kindOfBlue = {
  discogs_release_id: 1_234_567,
  discogs_instance_id: null,
  artist: "Miles Davis",
  title: "Kind Of Blue",
  year: 1959,
  label: "Columbia",
  genre: "Jazz",
  styles: ["Modal"],
  format_name: "Vinyl",
  format_qty: 1,
  format_descriptions: ["LP", "Album"],
  media: "vinyl",
  size_inches: 12,
  format_group: "lp",
  cover_url: null,
  thumb_url: null,
  discogs_url: "https://www.discogs.com/release/1234567",
  date_added: null,
};

async function openAddRecord(page: Page) {
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "+ Agregar un disco nuevo" }).first().click();
  return page.getByRole("dialog");
}

test("a busy demo says so in the visitor's language and loads on its own", async ({ page, context }) => {
  test.setTimeout(120_000);
  await inSpanish(context);
  let calls = 0;
  await page.route("**/api/demo", async (route) => {
    calls++;
    // The first answer is the server's own "too many requests"; the next ones go through.
    if (calls === 1) return route.fulfill({ status: 429, json: { code: "too_many", retryAfterMs: 2500 } });
    return route.continue();
  });
  await page.goto("/app?start=demo");
  await expect(page.getByText("Mucha gente está probando la demostración en este momento.", { exact: false })).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `test-results/demo-busy-${test.info().project.name}.png` });
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  expect(calls).toBeGreaterThanOrEqual(2);
  await expect(page.getByText("Algo salió mal")).toHaveCount(0);
  await expect(page.getByText("Too many", { exact: false })).toHaveCount(0);
  // ?start=demo was answered: it's gone from the address.
  expect(new URL(page.url()).search).toBe("");
});

test("Discogs search errors are translated, and a busy search tries again by itself", async ({ page, context }) => {
  test.setTimeout(120_000);
  await inSpanish(context);
  let searches = 0;
  let mode: "busy-once" | "down" | "ok" = "busy-once";
  await page.route("**/api/discogs/search**", async (route) => {
    searches++;
    if (mode === "busy-once") {
      mode = "ok";
      return route.fulfill({ status: 429, json: { code: "too_many", retryAfterMs: 1500 } });
    }
    if (mode === "down") return route.fulfill({ status: 502, json: { code: "discogs_down" } });
    return route.fulfill({ json: { results: [kindOfBlue] } });
  });
  const dialog = await openAddRecord(page);

  await dialog.getByRole("searchbox").fill("Kind of Blue Miles Davis");
  await expect(dialog.getByText("Demasiadas búsquedas seguidas. Volvemos a intentarlo en unos segundos…")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: `test-results/search-busy-${test.info().project.name}.png` });
  await expect(dialog.getByRole("button", { name: /Miles Davis/ })).toBeVisible({ timeout: 15_000 });
  expect(searches).toBe(2);

  // Discogs down: a translated message and a way to try again without retyping.
  mode = "down";
  await dialog.getByRole("searchbox").fill("Blue Train John Coltrane");
  await expect(dialog.getByText("Discogs no respondió. Vuelve a intentarlo más tarde.")).toBeVisible({ timeout: 15_000 });
  await expect(dialog.getByText("Discogs search", { exact: false })).toHaveCount(0);
  mode = "ok";
  await dialog.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(dialog.getByRole("button", { name: /Miles Davis/ })).toBeVisible({ timeout: 15_000 });
});

test("a demo that can't load says so calmly, and its Try again loads the demo", async ({ page }) => {
  test.setTimeout(120_000);
  let offline = true;
  await page.route("**/api/demo", (route) => (offline ? route.abort("internetdisconnected") : route.continue()));
  await page.goto("/app?start=demo");
  await expect(page.getByRole("heading", { name: "The demo isn't available right now" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("No connection. Check your internet and try again.")).toBeVisible();
  // (The dev server's own overlay lists console errors; the page itself never shows them.)
  await expect(page.getByRole("main").getByText("Something went wrong")).toHaveCount(0);
  await expect(page.getByRole("main").getByText("Failed to fetch", { exact: false })).toHaveCount(0);
  // The address no longer asks for the demo, so "Try again" loads it itself (a reload would show the first screen).
  offline = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
});
