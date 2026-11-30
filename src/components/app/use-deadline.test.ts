import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installBrowser } from "@/test/browser-env";
import { renderHook } from "@/test/hook-runtime";

vi.mock("react", async () => await import("@/test/hook-runtime"));
const { useDeadline } = await import("./use-deadline");

/**
 * When Discogs data must leave the screen: on time, and also right after a
 * laptop wakes up, when timers are hours late.
 */

const HOUR = 60 * 60 * 1000;
const T0 = new Date("2026-11-30T10:00:00Z").getTime();

let browser: ReturnType<typeof installBrowser>;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  browser = installBrowser();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const watch = (until: number | null) => {
  const onPassed = vi.fn();
  const hook = renderHook((u: number | null) => useDeadline(u, onPassed), until);
  return { onPassed, hook };
};

describe("useDeadline", () => {
  it("calls when the time comes, not before", () => {
    const { onPassed, hook } = watch(T0 + 6 * HOUR);
    vi.advanceTimersByTime(6 * HOUR - 1);
    expect(onPassed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onPassed).toHaveBeenCalled();
    hook.unmount();
  });

  it("after the device slept past it, calls as soon as the page comes back into view or gets focus", () => {
    // Asleep for seven hours: the clock moved on, the timers didn't.
    const { onPassed, hook } = watch(T0 + 6 * HOUR);
    vi.setSystemTime(T0 + 7 * HOUR);
    expect(onPassed).not.toHaveBeenCalled();
    browser.document.dispatchEvent(new Event("visibilitychange"));
    expect(onPassed).toHaveBeenCalledTimes(1);
    browser.window.dispatchEvent(new Event("focus"));
    expect(onPassed).toHaveBeenCalledTimes(2);
    hook.unmount();
  });

  it("looks at the clock every minute, so a page left in view goes on time too", () => {
    const { onPassed, hook } = watch(T0 + 6 * HOUR);
    vi.setSystemTime(T0 + 7 * HOUR);
    vi.advanceTimersByTime(60_000);
    expect(onPassed).toHaveBeenCalled();
    hook.unmount();
  });

  it("does nothing for a hidden page, for no deadline, or once it's gone", () => {
    const { onPassed, hook } = watch(T0 + 6 * HOUR);
    vi.setSystemTime(T0 + 7 * HOUR);
    browser.document.visibilityState = "hidden";
    browser.document.dispatchEvent(new Event("visibilitychange"));
    expect(onPassed).not.toHaveBeenCalled();
    hook.unmount();
    browser.window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(7 * HOUR);
    expect(onPassed).not.toHaveBeenCalled();

    const none = watch(null);
    vi.advanceTimersByTime(24 * HOUR);
    browser.window.dispatchEvent(new Event("focus"));
    expect(none.onPassed).not.toHaveBeenCalled();
    none.hook.unmount();
  });
});
