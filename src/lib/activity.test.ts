import { describe, expect, it } from "vitest";
import { createActivity } from "./activity";

describe("work in progress", () => {
  it("is busy until every piece of work that began has ended", () => {
    const saves = createActivity();
    expect(saves.busy).toBe(false);
    saves.begin();
    saves.begin();
    saves.end();
    expect(saves.busy).toBe(true);
    saves.end();
    expect(saves.busy).toBe(false);
    // An extra end never makes it go negative.
    saves.end();
    saves.begin();
    expect(saves.busy).toBe(true);
  });

  it("tells a sync whether a save ran since it read the database", () => {
    const saves = createActivity();
    const mark = saves.mark();
    expect(saves.quietSince(mark)).toBe(true);
    // A save that began and ended since: what was read may be older than what's saved.
    saves.begin();
    expect(saves.quietSince(mark)).toBe(false);
    saves.end();
    expect(saves.quietSince(mark)).toBe(false);
    expect(saves.quietSince(saves.mark())).toBe(true);
  });

  it("never trusts a read taken while a save was running", () => {
    const saves = createActivity();
    saves.begin();
    const mark = saves.mark();
    expect(mark).toBeNull();
    saves.end();
    expect(saves.quietSince(mark)).toBe(false);
  });
});
