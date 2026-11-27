import { describe, expect, it } from "vitest";
import { NO_NOTICES, noticeSlots, type NoticeSlots } from "./notice-queue";

type N = { text: string; undo?: { id: string }; moves?: string[] };
const empty = NO_NOTICES as NoticeSlots<N>;
const added: N = { text: "Record added: 3 moves.", undo: { id: "r1" }, moves: ["a", "b", "c"] };
const synced: N = { text: "1 new record is on your shelf now." };

describe("notices", () => {
  it("show what the user did at once", () => {
    expect(noticeSlots(empty, added).current).toBe(added);
    expect(noticeSlots(noticeSlots(empty, synced), added).current).toBe(added);
  });

  it("keep Undo and the list of moves on screen while a background sync finishes", () => {
    const slots = noticeSlots(noticeSlots(empty, added), { background: synced });
    expect(slots).toEqual({ current: added, waiting: synced });
    // Dismissing it shows the sync's result, then nothing.
    const next = noticeSlots(slots, { dismiss: true });
    expect(next).toEqual({ current: synced, waiting: null });
    expect(noticeSlots(next, { dismiss: true })).toEqual({ current: null, waiting: null });
  });

  it("let a sync's result replace a notice without Undo or moves", () => {
    const plain: N = { text: "Back on the shelf." };
    expect(noticeSlots(noticeSlots(empty, plain), { background: synced }).current).toBe(synced);
  });

  it("keep the waiting one behind what the user does next", () => {
    const waiting = noticeSlots(noticeSlots(empty, added), { background: synced });
    const undone: N = { text: "Undone." };
    expect(noticeSlots(waiting, undone)).toEqual({ current: undone, waiting: synced });
  });
});

describe("notices when the shelf on screen changes underneath them", () => {
  it("are all dropped when the app switches to another account or to the browser demo, Undo and all", () => {
    // A recompute's Undo in the demo must never reach the account signed in afterwards.
    const demoUndo: N = { text: "Map updated: 40 records changed compartment.", undo: { id: "demo-layout" } };
    const slots = noticeSlots(noticeSlots(empty, demoUndo), { background: synced });
    expect(slots).toEqual({ current: demoUndo, waiting: synced });
    expect(noticeSlots(slots, { reset: true })).toEqual({ current: null, waiting: null });
  });

  it("drop a waiting list of moves once the whole layout changes, and keep a waiting message without moves", () => {
    const placedNew: N = { text: "5 new records are on your shelf now, with 5 moves.", moves: ["a", "b", "c", "d", "e"] };
    const undone: N = { text: "Undone: the map is back to how it was." };
    // The sync's moves name compartments of the layout that's gone: they'd send records to the wrong place.
    const waitingMoves = noticeSlots(noticeSlots(empty, added), { background: placedNew });
    expect(noticeSlots(waitingMoves, { newLayout: undone })).toEqual({ current: undone, waiting: null });
    // A warning that lists nothing still has something to say.
    const failed: N = { text: "Couldn't update from Discogs." };
    const waitingWarning = noticeSlots(noticeSlots(empty, added), { background: failed });
    expect(noticeSlots(waitingWarning, { newLayout: undone })).toEqual({ current: undone, waiting: failed });
  });
});
