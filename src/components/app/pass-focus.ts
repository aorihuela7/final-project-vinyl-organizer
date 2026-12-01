/**
 * Keyboard focus never falls to the page. When the control that has it is
 * about to be disabled or to go away (an Undo that's done, a confirmation
 * answered, an arrow that reached the end of its row), focus goes on to the
 * next sensible place: the first of the targets that can take it, right away
 * when one already can, or once React has drawn it (a few frames later). For a
 * few frames after, focus that falls to the page again (the place it went to
 * went away too) goes on to the next target. Focus that's somewhere else is
 * left alone: the user moved on, or never had it on that control (Safari
 * doesn't focus a button on a click).
 */

/** What passing focus needs of an element (every HTMLElement has it). */
export type FocusTarget = {
  readonly isConnected: boolean;
  matches(selectors: string): boolean;
  focus(): void;
};

/** Where passing focus looks (the page, or a stand-in in tests). */
export type FocusEnv<E extends FocusTarget> = {
  /** What has focus now (null or the body: nothing). */
  active(): E | null;
  body: E | null;
  /** `inner` is `outer` or inside it. */
  within(outer: E, inner: E): boolean;
  nextFrame(run: () => void): void;
};

/** How many frames after the first try passing focus keeps an eye on it. */
export const FOCUS_FRAMES = 6;

/** Passes focus from `from` to the first of `targets` that can take it, now and over the next frames (see above). */
export function passFocusIn<E extends FocusTarget>(env: FocusEnv<E>, from: E | null, targets: ReadonlyArray<() => E | null | undefined>): void {
  // Where this put focus: it keeps watching while focus stays there.
  const placed = new Set<E>();
  let frame = 0;
  const step = () => {
    const active = env.active();
    // Nothing has focus, or what has it can't keep it (disabled, or gone from the page).
    const lost = !active || active === env.body || !active.isConnected || active.matches(":disabled");
    if (lost || (from && env.within(from, active))) {
      for (const target of targets) {
        const el = target();
        if (!el || !el.isConnected || el.matches(":disabled")) continue;
        el.focus();
        if (env.active() === el) {
          placed.add(el);
          break;
        }
      }
    } else if (!placed.has(active)) return;
    if (++frame <= FOCUS_FRAMES) env.nextFrame(step);
  };
  step();
}

/** On the page: from the control that's going away (the button pressed, usually) to the first target that can take focus. */
export function passFocus(from: Element | null | undefined, ...targets: Array<() => HTMLElement | null | undefined>): void {
  const env: FocusEnv<HTMLElement> = {
    active: () => document.activeElement as HTMLElement | null,
    body: document.body,
    within: (outer, inner) => outer.contains(inner),
    nextFrame: (run) => void requestAnimationFrame(run),
  };
  passFocusIn(env, (from as HTMLElement | null | undefined) ?? null, targets);
}
