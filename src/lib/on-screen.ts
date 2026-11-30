/**
 * Whether a page is on screen, for work that has to wait while it isn't.
 *
 * Next keeps a page it just left alive but hidden (React's <Activity>): its
 * effects are cleaned up, its state stays, and coming back runs them again.
 * Work started on it (the demo loading, an import's steps, a save's answer)
 * waits at its next step while the page is hidden, and goes on once it's
 * shown; a page Next drops for good is never shown again, so its work never
 * goes on. No React here: the app's hook drives it from an effect.
 */
export type OnScreen = {
  /** The page is on screen now. */
  readonly shown: boolean;
  /** How many times the page was left and kept hidden: what was read before one of them may be old by now. */
  readonly hides: number;
  /** Resolves at once on screen; otherwise once the page is shown again (never, once it's gone for good). */
  whenShown(): Promise<void>;
  show(): void;
  hide(): void;
};

export function createOnScreen(): OnScreen {
  let shown = true;
  let hides = 0;
  let waiting: Array<() => void> = [];
  return {
    get shown() {
      return shown;
    },
    get hides() {
      return hides;
    },
    whenShown() {
      return shown ? Promise.resolve() : new Promise<void>((resolve) => waiting.push(resolve));
    },
    show() {
      shown = true;
      const resume = waiting;
      waiting = [];
      for (const go of resume) go();
    },
    hide() {
      shown = false;
      // React's StrictMode hides and shows a page in the same breath (in development): that isn't leaving it.
      queueMicrotask(() => {
        if (!shown) hides++;
      });
    },
  };
}
