import type { Locator, Page } from "@playwright/test";
import { expect, recordCard, test } from "./fixtures";

/**
 * Dialogs and focus, reduced motion, tap targets on phones, contrast, and
 * names for screen readers, on shelves seeded in this browser (no server, no
 * Discogs): Bench, 4 rows of 3 compartments of LPs with three records in each
 * but the last, and Rack, two cubes for CDs with records in the first cube's
 * two rows.
 */

const ARTISTS = [
  "Abba", "Bjork", "Cerati", "Divididos", "Enanitos Verdes", "Hermetica", "Illya Kuryaki", "Jaguares", "Kevin Johansen", "La Renga",
  "Mana", "Nirvana", "Oasis", "Patricio Rey", "Queen", "Radiohead", "Soda Stereo", "Toto", "Vilma Palma", "Zoe",
];

/** A 1 × 1 PNG, served for the one cover in the collection. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const COVER = "https://i.discogs.com/e2e/abba.png";

type Seeded = { artist: string; title: string; cd?: boolean };

function stored({ artist, title, cd = false }: Seeded, i: number) {
  const cover = artist === "Abba" ? COVER : null;
  return {
    id: `a${i}`,
    discogs_release_id: 600_000 + i,
    discogs_instance_id: 610_000 + i,
    artist,
    title,
    year: 1990,
    label: "Sello",
    genre: "Rock",
    styles: [],
    format_name: cd ? "CD" : "Vinyl",
    format_qty: 1,
    format_descriptions: cd ? ["Album"] : ["LP", "Album"],
    media: cd ? "cd" : "vinyl",
    size_inches: cd ? null : 12,
    format_group: cd ? "cd" : "lp",
    cover_url: cover,
    thumb_url: cover,
    discogs_url: `https://www.discogs.com/release/${600_000 + i}`,
    date_added: null,
    origin: "import",
  };
}

async function seed(page: Page) {
  const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  const lps: Seeded[] = [
    ...ARTISTS.map((artist) => ({ artist, title: `Lo mejor de ${artist}` })),
    ...Array.from({ length: 13 }, (_, i) => ({ artist: "Fito Páez", title: `Disco ${String(i + 1).padStart(2, "0")}` })),
  ].sort((a, b) => collator.compare(a.artist, b.artist) || collator.compare(a.title, b.title));
  const cds: Seeded[] = [1, 2, 3, 4].map((n) => ({ artist: "Charly García", title: `Clics ${n}`, cd: true }));
  const records = [...lps, ...cds].map(stored);
  // Three LPs in each of Bench's first eleven compartments (the twelfth stays empty); two CDs in each row of Rack's first cube.
  const placement = records.map((r, i): [string, string] => {
    if (i < lps.length) {
      const k = Math.floor(i / 3);
      return [r.id, `0:${Math.floor(k / 3)}:${k % 3}`];
    }
    return [r.id, i - lps.length < 2 ? "1:0:0" : "1:1:0"];
  });
  const snapshot = {
    version: 2,
    records,
    fetchedAt: new Date().toISOString(),
    config: {
      furniture: [
        { key: "f0", name: "Bench", template: "custom", media: "lp", rows: 4, cols: 3, traversal: "rows", defaultCapacity: 20, sortIndex: 0, compartments: [] },
        { key: "f1", name: "Rack", template: "custom", media: "cd", rows: 2, cols: 2, traversal: "columns", defaultCapacity: 30, sortIndex: 1, compartments: [] },
      ],
      settings: { sortLevels: ["artist"], ignoreArticles: false, slackPct: 10 },
    },
    placement,
    events: [],
    locations: [],
  };
  await page.addInitScript((value) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("ro:local-v1", value);
    sessionStorage.setItem("seeded", "1");
  }, JSON.stringify(snapshot));
  await page.route("https://i.discogs.com/**", (route) => route.fulfill({ body: PNG, contentType: "image/png" }));
  // Record cards ask Discogs for the tracklist, and "Add a new record" searches it: empty answers.
  await page.route(/\/api\/discogs\/release\/\d+/, (route) => route.fulfill({ json: { tracklist: [] } }));
  await page.route("**/api/discogs/search**", (route) => route.fulfill({ json: { results: [] } }));
  await page.goto("/app");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
}

const searchField = (page: Page) => page.getByLabel("Search for an artist or a title in your collection");
const results = (page: Page) => page.getByRole("listbox", { name: "Search results" });

/** Records the page's scroll positions, frame by frame, for a moment after `action`: how many it went through, and where it ended. */
async function scrollsDuring(page: Page, action: () => Promise<void>): Promise<number[]> {
  await page.evaluate(() => {
    const w = window as unknown as { scrolls: number[] };
    w.scrolls = [];
    const start = performance.now();
    const tick = () => {
      w.scrolls.push(Math.round(window.scrollY));
      if (performance.now() - start < 1500) requestAnimationFrame(tick);
    };
    tick();
  });
  await action();
  await page.waitForTimeout(1700);
  return page.evaluate(() => [...new Set((window as unknown as { scrolls: number[] }).scrolls)]);
}

/** Positions that are neither where the page started nor where it ended (give or take a little layout settling): the frames of a slide. */
const inBetween = (positions: number[]) => positions.filter((p) => p !== positions[0] && Math.abs(p - positions.at(-1)!) > 20);

/** Whether a tap this many px above or below a control's edge still lands on it. */
async function tapsAround(target: Locator, px: number) {
  return target.evaluate((el, d) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const lands = (y: number) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit && (hit === el || el.contains(hit));
    };
    return { above: lands(r.top - d), below: lands(r.bottom + d) };
  }, px);
}

test("dialogs keep focus in the field being typed in, and Escape right after opening goes back to the button", async ({ page }) => {
  await seed(page);
  const open = page.getByRole("button", { name: "+ Add a new record" });
  await open.click();
  const add = page.getByRole("dialog", { name: "Add a new record" });
  const search = add.getByRole("searchbox");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(add).toHaveCount(0);
  await expect(open).toBeFocused();

  // The app redraws under the dialog (crossing 900 px does, as a sync does on every page): the keys typed all land.
  await open.press("Enter");
  await expect(search).toBeFocused();
  await page.keyboard.type("kin");
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width < 900 ? 1000 : 800, height: size.height });
  await page.waitForTimeout(300);
  await page.keyboard.type("d");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("kind");
  await page.setViewportSize(size);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("picking a record and jumping along the rail move the page at once, without sliding", async ({ page }) => {
    await seed(page);
    await searchField(page).fill("zoe");
    const pick = await scrollsDuring(page, () => results(page).getByRole("option").first().click());
    // From the top straight to the compartment, far down, never through the positions in between.
    expect(pick.at(-1)).toBeGreaterThan(200);
    expect(inBetween(pick)).toEqual([]);
    await expect(page.locator('[data-map] [data-found="true"]')).toBeInViewport();

    if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");
    await page.evaluate(() => window.scrollTo(0, 0));
    const rail = page.locator('[data-map] [data-media="lp"] nav[data-tour="rail"]').getByRole("button").last();
    const jump = await scrollsDuring(page, () => rail.click());
    expect(jump.at(-1)).toBeGreaterThan(200);
    expect(inBetween(jump)).toEqual([]);
  });
});

test("on a phone, small controls take a 44 px tap, and a compartment's plate is part of it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Tap areas grow on phones only.");
  await seed(page);
  // A small pill (32 px): a tap just above or below it still counts.
  const mapTab = page.locator('[data-view-tab="map"]');
  expect((await mapTab.boundingBox())!.height).toBeLessThan(40);
  expect(await tapsAround(mapTab, 5)).toEqual({ above: true, below: true });

  // A row of CDs: its button takes its plate (on the cube's board), and the plate stays brass with the default cursor.
  const cdRow = page.locator('[data-map] [data-media="cd"] [data-cube] [data-slot] [role="button"]').first();
  await expect(cdRow).toHaveAccessibleName("column 1, top row of CDs: C – Ch (Charly García), 2 of 30 records. Open the compartment");
  const plate = cdRow.locator(".surface-plate");
  await expect(plate).toHaveText("C – Ch", { useInnerText: true });
  expect(await plate.evaluate((el) => getComputedStyle(el).cursor)).toBe("default");
  expect((await cdRow.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Tapping a plate opens its compartment.
  const benchPlate = page.locator('[data-map] [data-media="lp"] [data-slot] [role="button"] .surface-plate').first();
  await benchPlate.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await benchPlate.tap();
  const sheet = page.getByRole("dialog", { name: "Bench, row 1, column 1" });
  await expect(sheet).toBeVisible();
  // Its Close and its list of records are at least 44 px tall.
  expect((await sheet.getByRole("button", { name: "Close" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await sheet.getByRole("listitem").first().getByRole("button").boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("names say things once: covers next to their titles, the page's heading, compartments by their plates, the card by its record", async ({ page }, testInfo) => {
  await seed(page);
  await expect(page.getByRole("heading", { level: 1, name: "My shelf" })).toHaveCount(1);

  // A result names the record once: its cover, right next to the artist and title, is decorative.
  await searchField(page).fill("abba");
  const option = results(page).getByRole("option").first();
  await expect(option).toHaveAccessibleName(/^Abba Lo mejor de Abba Bench, row 1, column 1, about \d+% in from the left$/);
  await expect(option.locator("img")).toHaveAttribute("alt", "");
  await searchField(page).fill("fito");
  await expect(results(page).getByRole("option").first()).toHaveAccessibleName(/^Fito Páez Disco 01 Bench, row 1, column 2, /);

  // Compartments say their plate as it reads, the names it stands for, and how full they are; an empty one, its count.
  await searchField(page).fill("");
  await expect(page.getByRole("button", { name: "row 1, column 1: A – C (Abba – Cerati), 3 of 20 records. Open the compartment", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "row 4, column 3, empty, 0 of 20 records. Open the compartment", exact: true })).toHaveCount(1);

  // The record card (a dialog on phones) is named by the record, then its place.
  await searchField(page).fill("abba");
  await results(page).getByRole("option").first().click();
  if (testInfo.project.name === "mobile") {
    await expect(page.getByRole("dialog")).toHaveAccessibleName("Lo mejor de Abba Bench, row 1, column 1");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();
  } else await expect(recordCard(page)).toHaveAccessibleName("Lo mejor de Abba Bench, row 1, column 1");

  // The builder's compartments say the number they show: their place in the order records flow.
  await page.getByRole("button", { name: "Shelves & order", exact: true }).click();
  await page.getByRole("article", { name: "Bench" }).getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("button", { name: "row 2, column 1: available, number 4 in the order", exact: true })).toHaveCount(1);
});

test("field edges stand out from the wall (3:1 or more)", async ({ page }) => {
  await seed(page);
  const ratio = await searchField(page).evaluate((el) => {
    const rgb = (color: string) => (color.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const luminance = (color: string) => {
      const [r, g, b] = rgb(color).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const edge = luminance(getComputedStyle(el).borderTopColor);
    const wall = luminance(getComputedStyle(document.body).backgroundColor);
    return (Math.max(edge, wall) + 0.05) / (Math.min(edge, wall) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(3);
});

test("the tour's record step stands beside the record card, covering none of it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "From 900 px up the record card is a column next to the map.");
  await seed(page);
  await page.getByRole("button", { name: /^Help/ }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "1 of 7" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  const step = page.getByRole("dialog").filter({ hasText: "2 of 7" });
  await expect(step).toBeVisible();
  const card = page.locator('aside[data-tour="record"]');
  await expect(card.locator("[data-record-card]")).toBeVisible();
  await expect
    .poll(async () => {
      const a = await step.boundingBox();
      const b = await card.boundingBox();
      return !!a && !!b && a.x + a.width <= b.x;
    })
    .toBe(true);
});
