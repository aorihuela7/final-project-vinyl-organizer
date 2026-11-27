import { afterEach, describe, expect, it, vi } from "vitest";

function fakeStorage() {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

/** A fresh copy of the module each time (it remembers dismissals in memory too). */
async function load() {
  vi.resetModules();
  return import("./hints");
}

describe("one-time hints", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("stay dismissed in this browser, and tell the page", async () => {
    const storage = fakeStorage();
    const window = new EventTarget();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", window);
    const { hintDone, markHintDone, subscribeHints } = await load();
    const changes = vi.fn();
    const stop = subscribeHints(changes);
    expect(hintDone("spread:user_1")).toBe(false);
    markHintDone("spread:user_1");
    expect(changes).toHaveBeenCalledTimes(1);
    expect(storage.data.get("ro:hint:spread:user_1")).toBe("done");
    expect((await load()).hintDone("spread:user_1")).toBe(true);
    expect(hintDone("spread:user_2")).toBe(false);
    stop();
  });

  it("without storage, stay dismissed until the page reloads", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    vi.stubGlobal("window", new EventTarget());
    const { hintDone, markHintDone } = await load();
    expect(hintDone("spread")).toBe(false);
    markHintDone("spread");
    expect(hintDone("spread")).toBe(true);
  });
});
