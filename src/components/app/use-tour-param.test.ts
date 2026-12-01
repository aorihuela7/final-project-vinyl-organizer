import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installBrowser } from "@/test/browser-env";
import { renderHook } from "@/test/hook-runtime";

vi.mock("react", async () => await import("@/test/hook-runtime"));
const { useTourParam } = await import("./use-tour-param");

type Props = { wants: boolean; ready: boolean; start: () => void };

let browser: ReturnType<typeof installBrowser>;
beforeEach(() => {
  vi.useFakeTimers();
  browser = installBrowser("http://localhost:3000/app?tour=1");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const render = (props: Props) => renderHook((p: Props) => useTourParam(p.wants, p.ready, p.start), props);

describe("/app?tour=1", () => {
  it("starts the tour once the app is ready, and the address forgets it", async () => {
    const start = vi.fn();
    const view = render({ wants: true, ready: false, start });
    await vi.advanceTimersByTimeAsync(1000);
    expect(start).not.toHaveBeenCalled();
    view.rerender({ wants: true, ready: true, start });
    await vi.advanceTimersByTimeAsync(600);
    expect(start).toHaveBeenCalledTimes(1);
    expect(browser.window.location.href).toBe("http://localhost:3000/app");
    view.unmount();
  });

  it("doesn't start it again each time the map changes", async () => {
    const start = vi.fn();
    const view = render({ wants: true, ready: true, start });
    await vi.advanceTimersByTimeAsync(600);
    // Before the address says it's gone, the app renders again with a new start (the map changed).
    view.rerender({ wants: true, ready: true, start: () => start() });
    await vi.advanceTimersByTimeAsync(600);
    expect(start).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it("starts it again when Help asks again on the same page Next kept alive", async () => {
    const start = vi.fn();
    const view = render({ wants: true, ready: true, start });
    await vi.advanceTimersByTimeAsync(600);
    expect(start).toHaveBeenCalledTimes(1);
    // The address forgot it; later Help on the landing page asks again, and Next shows this same page.
    view.rerender({ wants: false, ready: true, start });
    view.hide();
    browser.window.location.href = "http://localhost:3000/app?tour=1";
    view.show();
    view.rerender({ wants: true, ready: true, start });
    await vi.advanceTimersByTimeAsync(600);
    expect(start).toHaveBeenCalledTimes(2);
    view.unmount();
  });
});
