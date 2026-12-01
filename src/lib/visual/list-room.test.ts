import { describe, expect, it } from "vitest";
import { BRING_UP_BELOW_PX, MIN_LIST_PX, listMaxHeight, roomBelow } from "./list-room";

describe("list room", () => {
  it("is the space between the field and the bottom of the screen, less a small gap", () => {
    expect(roomBelow(300, 844)).toBe(532);
    // The keyboard is up: what's visible ends much higher.
    expect(roomBelow(300, 470)).toBe(158);
    // The field is already below what's visible.
    expect(roomBelow(900, 844)).toBeLessThan(0);
  });

  it("fits the list in the room under the field, up to the usual limit", () => {
    // Plenty of room (a field near the top): the usual 60% of the screen.
    expect(listMaxHeight(roomBelow(250, 900), 540)).toBe(540);
    // Banners pushed the search down: the list ends above the bottom of the screen.
    expect(listMaxHeight(roomBelow(520, 844), 506)).toBe(312);
  });

  it("never makes the list too short to use", () => {
    expect(listMaxHeight(roomBelow(700, 844), 506)).toBe(MIN_LIST_PX);
    expect(listMaxHeight(-40, 506)).toBe(MIN_LIST_PX);
  });

  it("asks a phone to bring the field up only when a useful list wouldn't fit", () => {
    expect(roomBelow(520, 844) < BRING_UP_BELOW_PX).toBe(false);
    expect(roomBelow(300, 470) < BRING_UP_BELOW_PX).toBe(true);
  });
});
