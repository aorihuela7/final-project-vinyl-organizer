import type { Page } from "@playwright/test";
import { clerk } from "@clerk/testing/playwright";
import { ensureTestUser } from "../scripts/lib/clerk-test";
import { expect, test } from "./fixtures";

/**
 * The ways in: one start screen on the landing page and in the app, a header
 * that fits any phone, the list of public collections with the keyboard and on
 * a phone, Clerk and the page titles in the visitor's language, and Help on the
 * app's first screen. Playwright answers for Discogs (samples, the demo, and
 * tracklists), so nothing here reaches it.
 */

const SAMPLES = {
  samples: [
    { username: "oddcd", count: 1302 },
    { username: "tubasmarty", count: 2210 },
    { username: "wooda", count: 845 },
    { username: "veale001", count: 1650 },
    { username: "wcdwinnell", count: 3120 },
  ],
};

/** The language a visitor picked earlier (the locale cookie). */
const pickLanguage = (page: Page, locale: string) => page.context().addCookies([{ name: "locale", value: locale, url: "http://localhost:3000" }]);

/** A small demo collection: forty LPs by forty artists. */
function demoPayload() {
  const records = Array.from({ length: 40 }, (_, i) => ({
    discogs_release_id: 900_000 + i,
    discogs_instance_id: 800_000 + i,
    artist: `Artist ${String.fromCharCode(65 + (i % 26))}${i}`,
    title: `Album ${i}`,
    year: 1970 + (i % 30),
    label: "Label",
    genre: "Rock",
    styles: [],
    format_name: "Vinyl",
    format_qty: 1,
    format_descriptions: ["LP", "Album"],
    media: "vinyl",
    size_inches: 12,
    format_group: "lp",
    cover_url: null,
    thumb_url: null,
    discogs_url: `https://www.discogs.com/release/${900_000 + i}`,
    date_added: null,
  }));
  return { records, fetchedAt: new Date().toISOString() };
}

test("the start screen says what starting from scratch is, and shows the shelf before the form on a phone", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  for (const path of ["/", "/app"]) {
    await page.goto(path);
    await expect(page.getByText("Start from scratch: an empty shelf where you add your records one by one. You'll create a free account first, so it's saved.")).toBeVisible({
      timeout: 60_000,
    });
    // The same choices with the same words on both screens.
    await expect(page.getByRole("combobox", { name: "Your Discogs username" })).toHaveAttribute("placeholder", "For example, vinylcollector");
    const shelf = (await page.getByRole("figure", { name: "An example shelf" }).boundingBox())!;
    const form = (await page.getByRole("heading", { name: "Import your collection from Discogs" }).boundingBox())!;
    // A phone shows the product before the form; a larger screen puts it next to the choices.
    if (testInfo.project.name === "mobile") expect(shelf.y + shelf.height).toBeLessThan(form.y);
    else expect(shelf.x).toBeGreaterThan(form.x + form.width);
  }
});

test("the header and the start buttons fit a 320 px phone in every language", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "A small phone.");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [locale, label, code, signUp] of [
    ["en", "Language", "EN", "Sign up"],
    ["es", "Idioma", "ES", "Crear cuenta"],
    ["pt", "Idioma", "PT", "Criar conta"],
  ]) {
    await pickLanguage(page, locale);
    for (const path of ["/", "/app"]) {
      await page.goto(path);
      await expect(page.locator("header").getByRole("button", { name: signUp })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
      // Nothing makes the page wider than the screen.
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${locale} ${path}`).toBeLessThanOrEqual(320);
    }
    // The language selector shows the short code; its name and its options keep the full names.
    await expect(page.locator("header").getByText(code, { exact: true })).toBeVisible();
    await expect(page.getByLabel(label)).toHaveValue(locale);
    await expect(page.getByLabel(label).locator("option")).toHaveText(["English", "Español", "Português"]);
  }
});

test("Tab from the username field reaches the list's Discogs link, then leaves the list", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Keyboard.");
  await page.route("**/api/discogs/samples", (route) => route.fulfill({ json: SAMPLES }));
  await page.goto("/");
  const field = page.getByRole("combobox", { name: "Your Discogs username" });
  const importButton = page.getByRole("button", { name: "Import", exact: true });
  await expect(importButton).toBeEnabled({ timeout: 60_000 });
  await field.focus();
  const list = page.getByRole("listbox", { name: "No Discogs account? Try a public collection" });
  await expect(list).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Data provided by Discogs" })).toBeFocused();
  await expect(list).toBeVisible();
  // Escape on the link closes the list, and focus goes back to the field, with the list still closed.
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  // The arrow keys open it again, as in any combobox; the option they pick is outlined in ink, not only tinted.
  await page.keyboard.press("ArrowDown");
  await expect(list).toBeVisible();
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await expect(list.getByRole("option").first()).toHaveCSS("outline-style", "solid");
  await expect(list.getByRole("option").nth(1)).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Data provided by Discogs" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(importButton).toBeFocused();
  await expect(list).toHaveCount(0);

  // On the app's first screen, what's wrong with a username is the field's description.
  await page.goto("/app");
  await page.getByRole("combobox", { name: "Your Discogs username" }).fill("not a name!");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Your Discogs username" })).toHaveAccessibleDescription(
    "Discogs usernames only use letters, numbers, dots, dashes, and underscores.",
  );
});

test("on a phone the username field comes to the top, with the list under it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "A phone.");
  await page.route("**/api/discogs/samples", (route) => route.fulfill({ json: SAMPLES }));
  await page.goto("/");
  const field = page.getByRole("combobox", { name: "Your Discogs username" });
  await expect(page.getByRole("button", { name: "Import", exact: true })).toBeEnabled({ timeout: 60_000 });
  await field.focus();
  const list = page.getByRole("listbox", { name: "No Discogs account? Try a public collection" });
  await expect(list).toBeVisible();
  const height = page.viewportSize()!.height;
  // The field is at the end of the page; the list opens in the page, so all of it is on screen.
  await expect.poll(async () => {
    const box = await list.boundingBox();
    return !!box && box.y + box.height <= height;
  }).toBe(true);
  // A keyboard takes the bottom of the screen: the field moves up to the top, under its label.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });
  await expect.poll(async () => (await field.boundingBox())!.y).toBeLessThan(80);
  const box = (await list.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(480);
});

test("on a phone the username field shows its whole example in every language, with Import under it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "A phone.");
  await page.route("**/api/discogs/samples", (route) => route.fulfill({ json: SAMPLES }));
  for (const [locale, label] of [["en", "Your Discogs username"], ["es", "Tu usuario de Discogs"], ["pt", "Seu usuário do Discogs"]] as const) {
    await pickLanguage(page, locale);
    for (const path of ["/", "/app"]) {
      await page.goto(path);
      const field = page.getByRole("combobox", { name: label });
      await expect(field).toBeVisible({ timeout: 60_000 });
      // The placeholder's text, put in the field for a moment (React isn't told): it fits without scrolling.
      const hidden = await field.evaluate((input: HTMLInputElement) => {
        const before = input.value;
        input.value = input.placeholder;
        const px = input.scrollWidth - input.clientWidth;
        input.value = before;
        return px;
      });
      expect(hidden, `${locale} ${path}`).toBe(0);
      const button = (await page.getByRole("button", { name: locale === "en" ? "Import" : "Importar", exact: true }).boundingBox())!;
      expect(button.y).toBeGreaterThan((await field.boundingBox())!.y);
    }
  }
});

test("sign-up and sign-in speak the visitor's language, and follow a language change", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(90_000);
  await pickLanguage(page, "es");
  await page.goto("/");
  await page.locator("header").getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByRole("heading", { name: "Crea tu cuenta" })).toBeVisible({ timeout: 30_000 });
  // It says why to sign up.
  await expect(page.getByText("Guarda tu repisa y ábrela desde cualquier dispositivo.")).toBeVisible();
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuar", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Inicia sesión" }).click();
  await expect(page.getByRole("heading", { name: "Inicia sesión en Record Organizer" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Inicia sesión en Record Organizer" })).toHaveCount(0);

  // Another language reaches Clerk too, without reloading the page.
  await page.getByLabel("Idioma").selectOption("pt");
  await page.locator("header").getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByRole("heading", { name: "Crie sua conta" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Salve sua estante e abra de qualquer dispositivo.")).toBeVisible();
  await page.keyboard.press("Escape");

  // English keeps Clerk's own words, with the same reason to sign up.
  await page.getByLabel("Idioma").selectOption("en");
  await page.locator("header").getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Save your shelf and open it on any device.")).toBeVisible();
  // Dressed like the app's own forms: the title in the display face, pill fields, and a pill button.
  await expect(page.getByRole("heading", { name: "Create your account" })).toHaveCSS("font-family", /Belleza/);
  await expect(page.getByLabel("Email address")).toHaveCSS("border-radius", "999px");
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toHaveCSS("border-radius", "999px");
});

test("page titles follow the language", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  await page.goto("/app");
  await expect(page).toHaveTitle("My shelf – Record Organizer", { timeout: 30_000 });
  await page.getByLabel("Language").selectOption("pt");
  await expect(page).toHaveTitle("Minha estante – Record Organizer", { timeout: 30_000 });
  await pickLanguage(page, "es");
  await page.goto("/sign-up");
  await expect(page).toHaveTitle("Crear cuenta – Record Organizer", { timeout: 30_000 });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^Arma tu repisa real, compartimiento por compartimiento\./);
});

test("signed in, the start screen and the account menu speak the visitor's language", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(120_000);
  const email = `e2e-menu-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await pickLanguage(page, "es");
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Armemos el mapa de tu repisa" })).toBeVisible({ timeout: 60_000 });
  // Signed in, nothing promises an account to create.
  await expect(page.getByText("Empezar de cero: una repisa vacía donde agregas tus discos uno por uno.", { exact: true })).toBeVisible();
  await expect(page.getByText("Tu colección tiene que ser pública en Discogs.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Abrir el menú de tu cuenta" }).click();
  await expect(page.getByRole("button", { name: "Administrar cuenta" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
});

test("signed in, the landing page's start lines are the signed-in ones from the first paint", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Runs once.");
  test.setTimeout(120_000);
  const email = `e2e-landing-${Date.now().toString(36)}+clerk_test@example.com`;
  await ensureTestUser(email);
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  // The page as the server sends it, before any script runs (Clerk's included): nothing promises an account to create.
  const html = await (await page.request.get("/")).text();
  expect(html).toContain("Start from scratch: an empty shelf where you add your records one by one.");
  expect(html).not.toContain("free account first");
  expect(html).not.toContain("free account to save it");
  // The same lines once Clerk has loaded.
  await page.goto("/");
  await expect(page.getByText("Your collection must be public on Discogs.", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("free account", { exact: false })).toHaveCount(0);
});

test("Help on the app's first screen runs the tour on the demo", async ({ page }) => {
  test.setTimeout(90_000);
  await page.route("**/api/demo", (route) => route.fulfill({ json: demoPayload() }));
  await page.route("**/api/discogs/release/**", (route) => route.fulfill({ json: { tracklist: [] } }));
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Let's map your shelf" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Help/ }).click();
  // No "we'll show you around later": the demo loads and the tour starts on it.
  await expect(page.getByRole("dialog").filter({ hasText: "1 of 7" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("[data-map]")).toBeVisible();
  await expect(page.getByText("We'll show you around as soon as your shelf is ready.")).toHaveCount(0);
});
