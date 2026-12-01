/**
 * A small stand-in for React's hooks, enough to run a custom hook in Vitest's
 * node environment without a DOM or another dependency: state, reducers,
 * refs, memos, effects (run after each render in order, cleanups first),
 * effect events, and useSyncExternalStore. A state update renders again on
 * the next microtask, so several updates in a row render once, as React
 * batches them. A hook can also be hidden and shown again, as Next does with
 * a page it keeps alive inside React's <Activity>.
 *
 * Tests replace "react" with this module (vi.mock) and drive the hook through
 * `renderHook`. Only for tests: the app never imports it.
 */

type EffectSlot = {
  kind: "effect";
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | undefined;
  pending: (() => void | (() => void)) | undefined;
  /** The effect as the latest render wrote it: what runs when a hidden hook is shown again. */
  latest: () => void | (() => void);
};
type Slot = { kind: "state"; value: unknown; set: (next: unknown) => void } | { kind: "memo"; value: unknown; deps: readonly unknown[] } | { kind: "ref"; ref: { current: unknown } } | EffectSlot;

type Root = {
  slots: Slot[];
  index: number;
  scheduled: boolean;
  unmounted: boolean;
  /** Hidden (a page Next keeps alive): it still renders, but its effects wait until it's shown again. */
  hidden: boolean;
  render: () => void;
  schedule: () => void;
};

let active: Root | null = null;

function current(): Root {
  if (!active) throw new Error("A hook was called outside renderHook.");
  return active;
}

function changed(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) {
  if (!a || !b || a.length !== b.length) return true;
  return a.some((v, i) => !Object.is(v, b[i]));
}

function slotAt<S extends Slot>(root: Root, create: () => S): S {
  const i = root.index++;
  if (!root.slots[i]) root.slots[i] = create();
  return root.slots[i] as S;
}

/** A state slot: its value, and a setter that renders again when the value changes (stable, like React's). */
function stateSlot<T>(initial: () => T): Extract<Slot, { kind: "state" }> {
  const root = current();
  return slotAt(root, () => {
    const s: Extract<Slot, { kind: "state" }> = { kind: "state", value: initial(), set: () => {} };
    s.set = (next: unknown) => {
      const value = typeof next === "function" ? (next as (p: unknown) => unknown)(s.value) : next;
      if (Object.is(value, s.value)) return;
      s.value = value;
      root.schedule();
    };
    return s;
  });
}

/** A memo slot: computed again only when a dependency changed. */
function memoSlot<T>(compute: () => T, deps: readonly unknown[]): T {
  const root = current();
  const i = root.index++;
  const existing = root.slots[i] as Extract<Slot, { kind: "memo" }> | undefined;
  if (existing && !changed(existing.deps, deps)) return existing.value as T;
  const value = compute();
  root.slots[i] = { kind: "memo", value, deps };
  return value;
}

export function useState<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void] {
  const slot = stateSlot(() => (typeof initial === "function" ? (initial as () => T)() : initial));
  return [slot.value as T, slot.set as (next: T | ((previous: T) => T)) => void];
}

export function useReducer<S, A>(reducer: (state: S, action: A) => S, initial: S): [S, (action: A) => void] {
  const slot = stateSlot(() => initial);
  const dispatch = memoSlot(() => (action: A) => slot.set((s: unknown) => reducer(s as S, action)), [slot]);
  return [slot.value as S, dispatch];
}

export function useRef<T>(initial: T): { current: T } {
  const slot = slotAt(current(), () => ({ kind: "ref" as const, ref: { current: initial as unknown } }));
  return slot.ref as { current: T };
}

export function useMemo<T>(compute: () => T, deps: readonly unknown[]): T {
  return memoSlot(compute, deps);
}

export function useCallback<T>(fn: T, deps: readonly unknown[]): T {
  return memoSlot(() => fn, deps);
}

export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]) {
  const slot = slotAt<EffectSlot>(current(), () => ({ kind: "effect", deps: undefined, cleanup: undefined, pending: undefined, latest: effect }));
  slot.latest = effect;
  // No deps: after every render. Otherwise the first time, and whenever one of them changed.
  if (deps === undefined || slot.deps === undefined || changed(slot.deps, deps)) {
    slot.pending = effect;
    slot.deps = deps;
  }
}

export const useLayoutEffect = useEffect;

/** A stable function that always calls the latest `fn`, as React's useEffectEvent gives effects and their callbacks. */
export function useEffectEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const slot = slotAt(current(), () => ({ kind: "ref" as const, ref: { current: fn as unknown } }));
  slot.ref.current = fn;
  return memoSlot(() => (...args: A) => (slot.ref.current as (...args: A) => R)(...args), []);
}

export function useSyncExternalStore<T>(_subscribe: unknown, getSnapshot: () => T): T {
  return getSnapshot();
}

let ids = 0;
export function useId() {
  return memoSlot(() => `id-${++ids}`, []);
}

/** Runs an effect's cleanup once. */
function cleanUp(slot: Slot | undefined) {
  if (slot?.kind !== "effect") return;
  slot.cleanup?.();
  slot.cleanup = undefined;
}

/**
 * Runs `hook(props)` as a component would. `result()` is what the latest
 * render returned; `rerender(props)` renders again with other props;
 * `unmount()` runs every cleanup. `hide()` is what React's <Activity> does
 * to a page Next keeps alive after leaving it: every cleanup runs, the state
 * stays, and it goes on rendering without running effects; `show()` runs
 * every effect again, as coming back to the page does, then (as StrictMode
 * does in development, unless `strict` is false) every cleanup and every
 * effect once more. Unmounting a hidden hook runs no cleanup twice.
 */
export function renderHook<P, R>(hook: (props: P) => R, initialProps: P) {
  let props = initialProps;
  let result: R;
  const root: Root = {
    slots: [],
    index: 0,
    scheduled: false,
    unmounted: false,
    hidden: false,
    render() {
      if (root.unmounted) return;
      active = root;
      root.index = 0;
      try {
        result = hook(props);
      } finally {
        active = null;
      }
      if (root.hidden) return;
      const effects = root.slots.filter((s): s is EffectSlot => s?.kind === "effect" && !!s.pending);
      for (const e of effects) {
        e.cleanup?.();
        e.cleanup = undefined;
      }
      for (const e of effects) {
        const run = e.pending!;
        e.pending = undefined;
        const cleanup = run();
        e.cleanup = typeof cleanup === "function" ? cleanup : undefined;
      }
    },
    schedule() {
      if (root.scheduled || root.unmounted) return;
      root.scheduled = true;
      queueMicrotask(() => {
        root.scheduled = false;
        root.render();
      });
    },
  };
  root.render();
  return {
    result: () => result,
    rerender(next: P) {
      props = next;
      root.render();
    },
    hide() {
      root.hidden = true;
      for (const s of root.slots) cleanUp(s);
    },
    show({ strict = true }: { strict?: boolean } = {}) {
      root.hidden = false;
      const runAll = () => {
        for (const s of root.slots) {
          if (s?.kind !== "effect") continue;
          s.pending = undefined;
          const cleanup = s.latest();
          s.cleanup = typeof cleanup === "function" ? cleanup : undefined;
        }
      };
      runAll();
      // In development, StrictMode runs them once more, right away, when an <Activity> is shown: cleanups, then effects.
      if (!strict) return;
      for (const s of root.slots) cleanUp(s);
      runAll();
    },
    unmount() {
      root.unmounted = true;
      for (const s of root.slots) cleanUp(s);
    },
  };
}
