/**
 * One notice on screen at a time, with room for one waiting. A result from a
 * background sync waits while the notice on screen has an Undo or a list of
 * moves (the only record of what to shift on the real shelf), and shows once
 * that one is dismissed. Anything the user did shows at once.
 */

/** What makes a notice worth keeping on screen. */
type Holdable = { undo?: unknown; undoLayout?: unknown; moves?: readonly unknown[] };

export type NoticeSlots<N> = { current: N | null; waiting: N | null };

/**
 * A notice from something the user did (or null to clear it), a background sync's result, the one on screen
 * dismissed, every notice dropped (`reset`: the app now shows another account, or the browser demo), or a
 * notice about a whole new layout (`newLayout`: a recompute or its Undo), which also drops a waiting notice
 * that lists moves: they were made on compartments of the layout that's gone.
 */
export type NoticeAction<N> = N | null | { background: N } | { dismiss: true } | { reset: true } | { newLayout: N };

export const NO_NOTICES: NoticeSlots<never> = { current: null, waiting: null };

const holds = (n: Holdable | null) => !!n && (!!n.undo || !!n.undoLayout || (n.moves?.length ?? 0) > 0);

export function noticeSlots<N extends Holdable>(slots: NoticeSlots<N>, action: NoticeAction<N>): NoticeSlots<N> {
  if (action && typeof action === "object") {
    if ("dismiss" in action) return { current: slots.waiting, waiting: null };
    if ("reset" in action) return NO_NOTICES;
    if ("newLayout" in action) return { current: action.newLayout, waiting: (slots.waiting?.moves?.length ?? 0) > 0 ? null : slots.waiting };
    if ("background" in action) {
      return holds(slots.current) ? { current: slots.current, waiting: action.background } : { current: action.background, waiting: slots.waiting };
    }
  }
  return { current: action as N | null, waiting: slots.waiting };
}
