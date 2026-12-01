import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Shelves & order never loses or misreports the user's work: in the browser demo, without an account. */

async function openDemoSetup(page: Page) {
  await page.goto("/app?start=demo");
  await expect(page.locator("[data-map]")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Shelves & order" }).click();
}

test("numbers can be retyped, edits survive the map tab, and nothing is lost without asking", async ({ page }) => {
  test.setTimeout(120_000);
  await openDemoSetup(page);
  // Nothing changed yet: no sticky bar asking to save.
  await expect(page.getByText("Unsaved changes", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);

  // Clearing Rows and typing 5 gives 5 (not 15), and the turntable cubes stay blocked.
  await page.getByRole("article", { name: "Living room" }).getByRole("button", { name: "Edit" }).click();
  const rows = page.getByRole("spinbutton", { name: "Rows" });
  await rows.fill("");
  await rows.pressSequentially("5");
  await rows.press("Tab");
  await expect(rows).toHaveValue("5");
  await expect(page.getByRole("button", { name: /: blocked/ })).toHaveCount(2);
  await expect(page.getByText("Unsaved changes: generate the map to save them.")).toBeVisible();

  // An emptied name comes back instead of silently greying out "Generate map".
  const name = page.getByRole("textbox", { name: "Name" });
  await name.fill("");
  await expect(page.getByText("Give this shelf a name.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate map" })).toBeDisabled();
  await name.press("Tab");
  await expect(name).toHaveValue("Cube shelf 4×5");
  await expect(page.getByRole("button", { name: "Generate map" })).toBeEnabled();

  // The map tab keeps the edits, and says they're waiting.
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.locator("[data-map]")).toBeVisible();
  await page.getByRole("button", { name: /^Shelves & order ?\(unsaved changes\)$/ }).click();
  await expect(page.getByRole("article", { name: "Cube shelf 4×5" })).toBeVisible();

  // Removing a shelf can be undone in place.
  await page.getByRole("button", { name: "Remove Studio" }).click();
  await expect(page.getByText("You removed “Studio”.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("article", { name: "Studio" })).toBeVisible();

  // Cancel asks before discarding; afterwards the saved shelves are back.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Discard your changes to the shelves?")).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("article", { name: "Cube shelf 4×5" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.locator("[data-map]")).toBeVisible();
  await page.getByRole("button", { name: "Shelves & order", exact: true }).click();
  await expect(page.getByRole("article", { name: "Living room" })).toBeVisible();
  await expect(page.getByText("Unsaved changes", { exact: false })).toHaveCount(0);
});

test("reordering shelves of different formats moves nobody, and a recompute can be undone", async ({ page }) => {
  test.setTimeout(120_000);
  await openDemoSetup(page);
  // Studio (CDs) above Living room (LPs): each format flows through its own shelves, so nothing moves.
  await page.getByRole("button", { name: "Move Studio up" }).click();
  await page.getByRole("button", { name: "Generate map" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("No record will change compartment.")).toBeVisible();
  await sheet.getByRole("button", { name: "Back" }).click();

  // Without a CD shelf, the CDs have no shelf: that's not "they don't fit".
  await page.getByRole("button", { name: "Remove Studio" }).click();
  await page.getByRole("button", { name: "Generate map" }).click();
  await expect(sheet.getByText(/no CD shelf, so (they stay|it stays) off the map/)).toBeVisible();
  await expect(sheet.getByText(/don't fit|doesn't fit/)).toHaveCount(0);
  await expect(sheet.getByText("You'll have to move these records on your real shelf.")).toBeVisible();
  await sheet.getByRole("button", { name: "Recompute" }).press("Enter");
  await expect(page.getByText(/^Map updated: [\d,]+ records? changed compartment\.$/)).toBeVisible();
  await expect(page.getByText(/no CD shelf yet/)).toBeVisible();

  // Undo puts the map back as it was, Studio included.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone: the map is back to how it was.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Studio" })).toBeVisible();
  await expect(page.getByText(/no CD shelf yet/)).toHaveCount(0);
});

test("a format without a shelf gets one from the map, ready in Shelves & order", async ({ page }) => {
  test.setTimeout(120_000);
  await openDemoSetup(page);
  await page.getByRole("button", { name: "Remove Studio" }).click();
  await page.getByRole("button", { name: "Generate map" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).press("Enter");
  await expect(page.getByText(/no CD shelf yet/)).toBeVisible();

  await page.getByRole("button", { name: "Add a CD shelf" }).click();
  await expect(page.getByText("Your new shelf is open here. Adjust it if you need to, then generate the map.")).toBeInViewport();
  await expect(page.getByRole("combobox", { name: "Holds" })).toHaveValue("cd");
  // Back on the map without generating, and the same button again: the shelf already added opens, not a second one.
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: "Add a CD shelf" }).click();
  await expect(page.getByText("Your new shelf is open here. Adjust it if you need to, then generate the map.")).toBeInViewport();
  await expect(page.getByRole("combobox", { name: "Holds" })).toHaveValue("cd");
  await expect(page.getByRole("article", { name: /^CD shelf/ })).toHaveCount(1);
  await page.getByRole("button", { name: "Generate map" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Recompute" }).press("Enter");
  await expect(page.getByRole("region", { name: /^CD shelf/ })).toBeVisible();
  await expect(page.getByText(/no CD shelf yet/)).toHaveCount(0);
});
