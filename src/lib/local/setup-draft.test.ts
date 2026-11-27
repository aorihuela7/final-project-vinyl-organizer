import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newFurniture, DEFAULT_SETTINGS } from "@/lib/shelf/model";
import { clearSetupDraft, loadSetupDraft, saveSetupDraft, type StoredSetupDraft } from "./setup-draft";

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const draft = (base: string): StoredSetupDraft => {
  const living = newFurniture("kallax_4x4", 0, "lp", "Den");
  return { base, config: { furniture: [living], settings: { ...DEFAULT_SETTINGS, slackPct: 20 } }, removed: [{ shelf: newFurniture("tower_1x5", 1, "cd", "Studio"), at: 1 }] };
};

describe("unsaved shelf edits kept for the tab", () => {
  let storage: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    storage = fakeStorage();
    vi.stubGlobal("sessionStorage", storage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("comes back for the same owner and the same saved shelves, removed shelves included", () => {
    saveSetupDraft("local", draft("base-1"));
    const back = loadSetupDraft("local", "base-1");
    expect(back?.config.furniture[0]?.name).toBe("Den");
    expect(back?.config.settings.slackPct).toBe(20);
    expect(back?.removed[0]?.shelf.name).toBe("Studio");
    // Each owner has its own: another account's draft never shows.
    expect(loadSetupDraft("remote:user_2", "base-1")).toBeNull();
  });

  it("isn't given back once the saved shelves, the collection, or the account changed", () => {
    saveSetupDraft("remote:user_1", draft("base-1"));
    expect(loadSetupDraft("remote:user_1", "base-2")).toBeNull();
    // Reading never removes it: the app clears what it no longer keeps.
    expect(loadSetupDraft("remote:user_1", "base-1")).not.toBeNull();
    clearSetupDraft("remote:user_1");
    expect(storage.data.size).toBe(0);
  });

  it("ignores anything it didn't write", () => {
    storage.setItem("ro:setup-draft:local", "{not json");
    expect(loadSetupDraft("local", "base-1")).toBeNull();
    storage.setItem("ro:setup-draft:local", JSON.stringify({ base: "base-1", config: { furniture: [{ key: 1 }], settings: {} }, removed: [] }));
    expect(loadSetupDraft("local", "base-1")).toBeNull();
    storage.setItem("ro:setup-draft:local", JSON.stringify({ ...draft("base-1"), removed: [{ shelf: null, at: 0 }] }));
    expect(loadSetupDraft("local", "base-1")).toBeNull();
  });

  it("lives in memory only when storage isn't available", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    });
    expect(() => saveSetupDraft("local", draft("base-1"))).not.toThrow();
    expect(loadSetupDraft("local", "base-1")).toBeNull();
    expect(() => clearSetupDraft("local")).not.toThrow();
  });
});
