import { describe, expect, it } from "vitest";
import { createOnScreen } from "./on-screen";

/** Whether `promise` has settled once pending work has run. */
async function settled(promise: Promise<unknown>) {
  let done = false;
  void promise.then(() => (done = true));
  for (let i = 0; i < 5; i++) await Promise.resolve();
  return done;
}

describe("work waiting for the page to be on screen", () => {
  it("goes on at once while the page is shown", async () => {
    const screen = createOnScreen();
    expect(screen.shown).toBe(true);
    expect(await settled(screen.whenShown())).toBe(true);
  });

  it("waits while the page is hidden, and goes on once it's shown again", async () => {
    const screen = createOnScreen();
    screen.hide();
    const waiting = screen.whenShown();
    expect(await settled(waiting)).toBe(false);
    screen.show();
    expect(await settled(waiting)).toBe(true);
  });

  it("never goes on for a page that isn't shown again (Next dropped it)", async () => {
    const screen = createOnScreen();
    screen.hide();
    expect(await settled(screen.whenShown())).toBe(false);
  });

  it("counts the times the page was really left, not StrictMode hiding and showing it in the same breath", async () => {
    const screen = createOnScreen();
    screen.hide();
    screen.show();
    await Promise.resolve();
    expect(screen.hides).toBe(0);
    screen.hide();
    await Promise.resolve();
    screen.show();
    expect(screen.hides).toBe(1);
  });
});
