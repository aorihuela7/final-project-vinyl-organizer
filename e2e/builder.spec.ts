import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Shelves & order's shelf cards, the room on the shelves, the builder on a
 * phone, and keyboard focus, in a browser demo seeded in this browser (no
 * server, no Discogs): five LPs (two of them double albums), one single and
 * two CDs, on three shelves.
 */

type Shelf = { key: string; name: string; template: string; media: "lp" | "single" | "cd"; rows: number; cols: number; traversal: "rows" | "columns"; capacity: number; blocked?: Array<[number, number]> };

function shelf({ capacity, blocked = [], ...s }: Shelf, sortIndex: number) {
  const compartments = [];
  for (let row = 0; row < s.rows; row++)
    for (let col = 0; col < s.cols; col++)
      compartments.push({ row, col, status: blocked.some(([r, c]) => r === row && c === col) ? "blocked" : "available", capacity: null });
  return { ...s, defaultCapacity: capacity, sortIndex, compartments, section: null };
}

function record(i: number, artist: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    discogs_release_id: 610_000 + i,
    discogs_instance_id: 710_000 + i,
    artist,
    title,
    year: 1960 + i,
    label: "Impulse!",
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
    discogs_url: `https://www.discogs.com/release/${610_000 + i}`,
    date_added: null,
    id: `b${i}`,
    origin: "import",
    ...extra,
  };
}

const cd = { format_name: "CD", format_descriptions: ["Album"], media: "cd", size_inches: null, format_group: "cd" };

function seed(page: Page) {
  const records = [
    record(1, "Alice Coltrane", "Journey In Satchidananda"),
    record(2, "Charles Mingus", "Mingus Ah Um"),
    record(3, "John Coltrane", "Live At Birdland"),
    // Two double albums: two places each with thickness by format.
    record(4, "John Coltrane", "Live In Japan", { format_qty: 2 }),
    record(5, "Pharoah Sanders", "Karma", { format_qty: 2 }),
    record(6, "Nina Simone", "My Baby Just Cares For Me", { format_descriptions: ['7"', "45 RPM", "Single"], size_inches: 7, format_group: "single" }),
    record(7, "Bill Evans", "Sunday At The Village Vanguard", cd),
    record(8, "Keith Jarrett", "The Köln Concert", cd),
  ];
  const furniture = [
    // A cube shelf for LPs with the turntable on two cubes: 14 compartments of 10.
    shelf({ key: "s0", name: "Living room", template: "kallax_4x4", media: "lp", rows: 4, cols: 4, traversal: "rows", capacity: 10, blocked: [[1, 1], [1, 2]] }, 0),
    // A tower of five cubes for CDs: ten rows of CDs.
    shelf({ key: "s1", name: "Studio", template: "tower_1x5", media: "cd", rows: 10, cols: 1, traversal: "columns", capacity: 30 }, 1),
    shelf({ key: "s2", name: "Singles box", template: "record_box", media: "single", rows: 1, cols: 3, traversal: "rows", capacity: 100 }, 2),
  ];
  const where: Record<string, string> = { lp: "0:0:0", single: "2:0:0", cd: "1:0:0" };
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: { furniture, settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 } },
    placement: records.map((r) => [r.id, where[r.format_group as string]]),
    events: [],
    locations: [],
  };
  return page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
}

async function openSetup(page: Page) {
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Shelves & order" }).click();
}

/** Presses a button with the keyboard (on phones the dev server's badge can sit over a button). */
async function press(button: Locator) {
  await button.focus();
  await button.press("Enter");
}

test("shelf cards keep their names and say what they hold; the room on the shelves counts records and places apart", async ({ page }) => {
  await seed(page);
  await openSetup(page);

  // The name carries the size; the line says what a shelf holds and how many compartments (cubes for CDs in a tower of cubes).
  const living = page.getByRole("article", { name: "Living room" });
  await expect(living).toContainText("LPs (12″ and 10″), 14 compartments");
  await expect(living).toContainText("Holds 140");
  await expect(page.getByRole("article", { name: "Studio" })).toContainText("CDs, 5 cubes");
  await expect(page.getByRole("article", { name: "Singles box" })).toContainText("Singles (7″), 3 compartments");
  // A name is never cut down to a letter, on a phone either; removing a shelf is red.
  const name = page.getByRole("article", { name: "Singles box" }).getByText("Singles box", { exact: true });
  expect((await name.boundingBox())!.width).toBeGreaterThan(80);
  await expect(page.getByRole("button", { name: "Remove Studio" })).toHaveCSS("color", "rgb(161, 42, 27)");

  // What every shelf shares is in view with every shelf closed: free space, thickness, and how full each format is.
  const room = page.getByRole("region", { name: "Room on the shelves" });
  await expect(room.getByRole("spinbutton", { name: "Free space to leave" })).toHaveValue("10");
  await expect(room).toContainText("LPs (12″ and 10″): your 5 records would fill 4% of 140 places");
  await expect(room).toContainText("Singles (7″): your 1 record would fill 0% of 300 places");
  await expect(room).toContainText("CDs: your 2 records would fill 1% of 300 places");

  // Double albums by their number of discs: the collection doesn't grow, the places it takes do.
  await room.getByRole("checkbox", { name: /Count double albums/ }).check();
  await expect(room).toContainText("LPs (12″ and 10″): your 5 records take 7 places, 5% of 140");
  await expect(room).toContainText("Singles (7″): your 1 record takes 1 place, 0% of 300");
  await expect(page.getByText("Unsaved changes: generate the map to save them.")).toBeVisible();

  // The shelf's own form keeps only its own settings, and counts places too.
  await living.getByRole("button", { name: "Edit" }).click();
  const builder = page.getByRole("article", { name: "Living room" });
  await expect(builder.getByText("This shelf has 140 places")).toBeVisible();
  await expect(builder.getByText("14 compartments × 10 places, 2 blocked")).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Free space to leave" })).toHaveCount(1);
  await expect(builder.getByRole("spinbutton", { name: "Free space to leave" })).toHaveCount(0);

  // Resized, the shelf's template is named by its kind alone, and its card counts the new compartments.
  const cols = builder.getByRole("spinbutton", { name: "Columns" });
  await cols.fill("5");
  await cols.press("Enter");
  await expect(builder.getByRole("combobox", { name: "Template" }).locator("option:checked")).toHaveText("Cube shelf");
  await press(builder.getByRole("button", { name: "Done" }));
  await expect(page.getByRole("article", { name: "Living room" })).toContainText("LPs (12″ and 10″), 18 compartments");

  // Sorted by artist alone: the hint says the year is the pressing's, and how to keep an album's pressings together.
  const hint = page.getByText("Year is the year of your pressing on Discogs, so a 2019 reissue sorts as 2019.", { exact: false });
  await expect(hint).toContainText("To keep every pressing of an album together, add Then by: Title.");
  await page.getByRole("combobox", { name: "Then by" }).first().selectOption("title");
  await expect(hint).not.toContainText("To keep every pressing");
});

test("keyboard focus follows Edit, Done, a new shelf, and Generate map", async ({ page }) => {
  await seed(page);
  await openSetup(page);
  await press(page.getByRole("article", { name: "Studio" }).getByRole("button", { name: "Edit" }));
  await expect(page.getByRole("heading", { name: "Studio", level: 3 })).toBeFocused();
  await press(page.getByRole("button", { name: "Done" }));
  await expect(page.getByRole("article", { name: "Studio" }).getByRole("button", { name: "Edit" })).toBeFocused();

  // Reordering with the arrows: at the bottom or the top, the arrow pressed can't move the shelf further (it's
  // disabled), so focus goes to the other one; in between, it stays on the arrow pressed.
  await press(page.getByRole("button", { name: "Move Studio down" }));
  await expect.poll(() => rowsOnScreen(page)).toEqual(["Living room", "Singles box", "Studio"]);
  await expect(page.getByRole("button", { name: "Move Studio down" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Move Studio up" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => rowsOnScreen(page)).toEqual(["Living room", "Studio", "Singles box"]);
  await expect(page.getByRole("button", { name: "Move Studio up" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => rowsOnScreen(page)).toEqual(["Studio", "Living room", "Singles box"]);
  await expect(page.getByRole("button", { name: "Move Studio down" })).toBeFocused();

  // A shelf added from "Add a shelf" opens with focus on it.
  await press(page.getByRole("button", { name: "Record box", exact: true }));
  await expect(page.getByRole("heading", { name: "Record box", level: 3 })).toBeFocused();

  // After the map is generated, focus is on the Map tab, next to what changed.
  await press(page.getByRole("button", { name: "Generate map" }));
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).press("Enter");
  await expect(page.getByText(/^Map updated/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Map", exact: true })).toBeFocused();
});

test("on a phone the drawing sits under the fields that change it, and the sticky bar never hides what has focus", async ({ page }, testInfo) => {
  await seed(page);
  await openSetup(page);
  await page.getByRole("article", { name: "Living room" }).getByRole("button", { name: "Edit" }).click();
  // An edit, so the bar to generate the map stays at the bottom of the screen.
  await page.getByRole("textbox", { name: "Name" }).fill("Living room by the window");
  const bar = page.locator("[data-setup-bar]");
  await expect(bar).toBeVisible();

  // On a phone: rows and columns, then the drawing, then what the shelf holds. Wider, the drawing stands to the right.
  const cols = page.getByRole("spinbutton", { name: "Columns" });
  const drawing = (await page.getByText("Preview", { exact: true }).boundingBox())!;
  const totals = (await page.getByText(/^This shelf holds/).boundingBox())!;
  if (testInfo.project.name === "mobile") {
    expect((await cols.boundingBox())!.y).toBeLessThan(drawing.y);
    expect(drawing.y).toBeLessThan(totals.y);
  } else expect(drawing.x).toBeGreaterThan(totals.x + totals.width);
  // The tap modes are real buttons.
  expect((await page.getByRole("button", { name: "Tap to set capacity" }).boundingBox())!.height).toBeGreaterThanOrEqual(40);
  // On a phone the fill order's choices and the checkboxes are 44 px tall, and the two choices don't overlap.
  if (testInfo.project.name === "mobile") {
    const byRows = (await page.locator("label").filter({ has: page.getByRole("radio", { name: "By rows (left to right)" }) }).boundingBox())!;
    const byColumns = (await page.locator("label").filter({ has: page.getByRole("radio", { name: "By columns (top to bottom)" }) }).boundingBox())!;
    expect(byRows.height).toBeGreaterThanOrEqual(44);
    expect(byColumns.height).toBeGreaterThanOrEqual(44);
    expect(byColumns.y).toBeGreaterThanOrEqual(byRows.y + byRows.height);
    for (const name of [/^Count double albums/, /^Ignore leading articles/]) {
      expect((await page.locator("label").filter({ has: page.getByRole("checkbox", { name }) }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }

  // A compartment's own capacity: the field opens in view, above the bar, and Done goes back to the compartment.
  await page.getByRole("button", { name: "Tap to set capacity" }).click();
  await page.getByRole("button", { name: "row 4, column 1: available" }).click();
  const capacity = page.getByRole("spinbutton", { name: "Capacity of row 4, column 1" });
  await expect(capacity).toBeFocused();
  const clearOfBar = async (target: Locator) => {
    const a = (await target.boundingBox())!;
    const b = (await bar.boundingBox())!;
    return a.y + a.height <= b.y + 1;
  };
  expect(await clearOfBar(capacity)).toBe(true);
  expect(await clearOfBar(page.getByText("Leave it empty to use the shelf's 10."))).toBe(true);
  await capacity.fill("5");
  await press(page.getByRole("button", { name: "Done" }).nth(1));
  await expect(page.getByRole("button", { name: "row 4, column 1: available, capacity 5" })).toBeFocused();

  // Tabbing on from there, nothing that gets focus is hidden behind the bar.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    const hidden = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const sticky = document.querySelector("[data-setup-bar]");
      if (!el || !sticky || sticky.contains(el) || el === document.body) return null;
      const r = el.getBoundingClientRect();
      const b = sticky.getBoundingClientRect();
      const overlap = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
      return overlap > 1 ? `${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40)} (${Math.round(overlap)} px)` : null;
    });
    expect(hidden).toBeNull();
  }

  // A wide shelf keeps compartments you can tap: it scrolls sideways instead.
  await cols.fill("20");
  await cols.press("Enter");
  const last = page.getByRole("button", { name: "row 1, column 20: available" });
  expect((await last.boundingBox())!.width).toBeGreaterThanOrEqual(35);
});

test("unsaved shelf edits survive leaving the app, by the back button or a full load, until they're discarded", async ({ page }) => {
  await seed(page);
  // Leaving with edits asks first (beforeunload); here the person leaves anyway.
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/");
  await page.getByRole("link", { name: "Try the demo collection" }).click();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Shelves & order" }).click();
  await page.getByRole("article", { name: "Living room" }).getByRole("button", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Den");
  await expect(page.getByText("Unsaved changes: generate the map to save them.")).toBeVisible();

  // Back to the landing page (a client-side navigation nothing can stop), and into the app again.
  await page.goBack();
  await page.getByRole("link", { name: "Try the demo collection" }).click();
  await expect(page.getByRole("article", { name: "Den" }).or(page.getByRole("button", { name: /^Shelves & order ?\(unsaved changes\)$/ })).first()).toBeVisible({ timeout: 60_000 });

  // A full load of the app (a bookmark, a reload) starts it over: the edits are still there, kept for this tab.
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Shelves & order ?\(unsaved changes\)$/ }).click();
  await expect(page.getByRole("article", { name: "Den" })).toBeVisible();
  await expect(page.getByText("Unsaved changes: generate the map to save them.")).toBeVisible();

  // Discarded, they're gone for good.
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.locator("[data-map]")).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Shelves & order", exact: true }).click();
  await expect(page.getByRole("article", { name: "Living room" })).toBeVisible();
  await expect(page.getByText("Unsaved changes", { exact: false })).toHaveCount(0);
});

/** The rows under "Your shelves", top to bottom: shelf names, and removed shelves in parentheses. */
function rowsOnScreen(page: Page) {
  return page
    .locator('[aria-labelledby="shelves-heading"]')
    .locator('[id^="shelf-card-"], span[id^="removed-"]')
    .evaluateAll((rows) => rows.map((row) => (row.id.startsWith("removed-") ? `(${row.textContent?.match(/“(.+)”/)?.[1]})` : row.getAttribute("aria-label"))));
}

test("removed shelves keep their rows, and unsaved edits follow the language without counting it as a change", async ({ page }) => {
  await seed(page);
  await openSetup(page);
  // Studio, then Living room above it: each removed shelf stays where its card was.
  await page.getByRole("button", { name: "Remove Studio" }).click();
  await page.getByRole("button", { name: "Remove Living room" }).click();
  await expect.poll(() => rowsOnScreen(page)).toEqual(["(Living room)", "(Studio)", "Singles box"]);
  // Undone one by one, the shelves come back in their order: nothing left to save.
  await page.locator("#undo-remove-s1").click();
  await expect.poll(() => rowsOnScreen(page)).toEqual(["(Living room)", "Studio", "Singles box"]);
  await page.locator("#undo-remove-s0").click();
  await expect.poll(() => rowsOnScreen(page)).toEqual(["Living room", "Studio", "Singles box"]);
  await expect(page.getByText("Unsaved changes", { exact: false })).toHaveCount(0);

  // An edit started in English, then the language changes: the shelves' automatic names follow it.
  await page.getByRole("article", { name: "Living room" }).getByRole("button", { name: "Edit" }).click();
  const perCompartment = page.getByRole("spinbutton", { name: "Records per compartment" });
  await perCompartment.fill("12");
  await perCompartment.press("Enter");
  await expect(page.getByText("Unsaved changes: generate the map to save them.")).toBeVisible();
  await page.getByLabel("Language").selectOption("es");
  await expect(page.getByRole("heading", { name: "Sala", level: 3 })).toBeVisible();
  await expect(page.getByText("Cambios sin guardar: genera el mapa para guardarlos.")).toBeVisible();
  // Putting the edit back leaves nothing to save: the old language's names weren't a change.
  const discos = page.getByRole("spinbutton", { name: "Discos por compartimiento" });
  await discos.fill("10");
  await discos.press("Enter");
  await expect(page.getByText("Cambios sin guardar", { exact: false })).toHaveCount(0);
});

test("a recompute's Undo drops the edits made on the recomputed shelves", async ({ page }) => {
  await seed(page);
  await openSetup(page);
  await page.getByRole("combobox", { name: "First by" }).selectOption("title");
  await press(page.getByRole("button", { name: "Generate map" }));
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).press("Enter");
  await expect(page.getByText(/^Map updated/)).toBeVisible();

  // An edit on the recomputed shelves, then Undo on the map: the edit was made on shelves that are gone.
  await page.getByRole("button", { name: "Shelves & order", exact: true }).click();
  await page.getByRole("button", { name: "Remove Studio" }).click();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Shelves & order ?\(unsaved changes\)$/ })).toBeVisible();
  // Pressed with the keyboard, Undo goes once it's done: focus stays in the notice, on its ✕.
  await press(page.getByRole("button", { name: "Undo" }));
  const undone = page.getByRole("status").filter({ hasText: "Undone: the map is back to how it was." });
  await expect(undone).toBeVisible();
  await expect(undone.getByRole("button", { name: "Dismiss" })).toBeFocused();
  await page.getByRole("button", { name: "Shelves & order", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "First by" })).toHaveValue("artist");
  await expect(page.getByRole("article", { name: "Studio" })).toBeVisible();
  await expect(page.getByText("Unsaved changes", { exact: false })).toHaveCount(0);
});

test("with thickness by format, the compartment view counts places, as the map does", async ({ page }) => {
  await seed(page);
  await openSetup(page);
  await page.getByRole("checkbox", { name: /Count double albums/ }).check();
  await press(page.getByRole("button", { name: "Generate map" }));
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).press("Enter");
  await expect(page.getByText(/^Map updated/)).toBeVisible();
  // Five LPs, two of them double albums, in the first compartment: 7 places of 10.
  const first = page.getByRole("region", { name: "Living room" }).locator("[data-slot]").first();
  await expect(first).toContainText("7 of 10");
  await first.getByRole("button").first().click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("5 records, 7 of 10 places")).toBeVisible();
  await expect(sheet.getByText("7 of 10", { exact: true })).toBeVisible();
});

test("the simulator still answers where a browser can't start a worker", async ({ page }) => {
  await page.addInitScript(() => {
    (window as { Worker?: unknown }).Worker = undefined;
  });
  await seed(page);
  await openSetup(page);
  const simulator = page.getByRole("region", { name: "Purchase simulator" });
  await press(simulator.getByRole("button", { name: "Replay 100 purchases" }));
  await expect(simulator.getByText(/^With shelves that end up 98% full, .*8 purchases/)).toBeVisible();
  await expect(simulator.getByRole("button", { name: "Replay 100 purchases" })).toBeEnabled();
});

test("the tools under Shelves & order: the simulator names its methods by what they do, and sharing offers to sign up", async ({ page }) => {
  await seed(page);
  await openSetup(page);
  const simulator = page.getByRole("region", { name: "Purchase simulator" });
  await expect(simulator).toContainText("Uses your saved shelves.");
  // The answer's live region is there, empty, before the first run, so the first answer is read out too.
  await expect(simulator.locator('[aria-live="polite"]')).toHaveText("");
  // It runs in a worker, so a big collection doesn't freeze the page meanwhile.
  const worker = page.waitForEvent("worker", (w) => decodeURIComponent(w.url()).includes("simulate_worker"));
  await press(simulator.getByRole("button", { name: "Replay 100 purchases" }));
  await worker;
  await expect(simulator.getByText("Push forward", { exact: true })).toBeVisible();
  // The button kept keyboard focus while it ran.
  await expect(simulator.getByRole("button", { name: "Replay 100 purchases" })).toBeFocused();
  await expect(simulator.getByText("Fewest moves (what the app uses)", { exact: true })).toBeVisible();
  // Eight records on the shelves: eight purchases replayed, and the sentence says so.
  await expect(simulator.getByText(/^With shelves that end up 98% full, .*8 purchases/)).toBeVisible();
  await expect(simulator).not.toContainText(/\bv[12]\b|naive/);

  // Without an account, sharing says why it needs one and opens Clerk's sign-up right there.
  const share = page.getByRole("region", { name: "Share your shelf" });
  await expect(share.getByText("Guests can only see a shelf saved to an account.")).toBeVisible();
  await press(share.getByRole("button", { name: "Sign up to share" }));
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible({ timeout: 30_000 });
});

test("asking to import another collection moves keyboard focus to the question's Cancel, and Cancel gives it back", async ({ page }) => {
  await seed(page);
  // The public collections listed under the field are answered here, without Discogs.
  await page.route("**/api/discogs/samples**", (route) => route.fulfill({ json: { samples: [] } }));
  await openSetup(page);
  const panel = page.getByRole("region", { name: "Collection" });
  const importButton = panel.getByRole("button", { name: "Import", exact: true });
  // Without an account, it waits for Clerk's sign-up to load.
  await expect(importButton).toBeEnabled({ timeout: 30_000 });
  await panel.getByRole("combobox", { name: "Import your own collection from Discogs instead" }).fill("wooda");
  await press(importButton);
  await expect(panel.getByText("Replace your collection with the Discogs collection of “wooda”?")).toBeVisible();
  const cancel = panel.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(importButton).toBeFocused();

  const fromScratch = panel.getByRole("button", { name: "Start from scratch instead" });
  await press(fromScratch);
  await expect(panel.getByText("Start from scratch, with an empty collection?")).toBeVisible();
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(fromScratch).toBeFocused();
});

test("the question before discarding shelf edits gives keyboard focus back: Keep editing to Cancel, Discard to the Map tab", async ({ page }) => {
  await seed(page);
  await openSetup(page);
  await page.getByRole("button", { name: "Remove Studio" }).click();
  // Removing gives focus to its Undo a frame later: waited for, so it doesn't land after the presses below.
  await expect(page.locator("#undo-remove-s1")).toBeFocused();
  const cancel = page.locator("[data-setup-bar]").getByRole("button", { name: "Cancel" });
  await press(cancel);
  const keepEditing = page.getByRole("button", { name: "Keep editing" });
  await expect(keepEditing).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(keepEditing).toHaveCount(0);
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(keepEditing).toBeFocused();
  await press(page.getByRole("button", { name: "Discard" }));
  await expect(page.locator("[data-map]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Map", exact: true })).toBeFocused();
});
