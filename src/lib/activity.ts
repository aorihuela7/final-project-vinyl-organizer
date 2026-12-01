/**
 * Work in progress that other work has to wait for or stay out of: the
 * user's saves (a sync doesn't start next to one, and never writes or shows
 * what it read before one), and background syncs (one at a time). Counted at
 * once, in the same tick, where React state would reach a ref only after a
 * render.
 */
export type Activity = {
  begin(): void;
  end(): void;
  /** Something is running now. */
  readonly busy: boolean;
  /** A mark to compare later with quietSince; null while something runs (what's read now may miss it). */
  mark(): number | null;
  /** Nothing ran since `mark` was taken, and nothing runs now. */
  quietSince(mark: number | null): boolean;
};

export function createActivity(): Activity {
  let running = 0;
  let started = 0;
  return {
    begin() {
      running++;
      started++;
    },
    end() {
      running = Math.max(0, running - 1);
    },
    get busy() {
      return running > 0;
    },
    mark() {
      return running > 0 ? null : started;
    },
    quietSince(mark) {
      return mark !== null && running === 0 && started === mark;
    },
  };
}
