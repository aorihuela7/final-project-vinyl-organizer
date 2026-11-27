import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PENDING_MAX_AGE_MS, clearPendingImport, dropPendingImportBefore, peekPendingImport, setPendingImport, takePendingImport } from "./pending";

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("a collection asked for before signing up", () => {
  let storage: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("waits for the sign-up, then is taken once", () => {
    setPendingImport("ana", {}, 1_000);
    expect(peekPendingImport(2_000)).toEqual({ username: "ana", at: 1_000, confirmed: false });
    expect(takePendingImport(2_000)?.username).toBe("ana");
    expect(takePendingImport(2_000)).toBeNull();
  });

  it("remembers that the Collection panel already asked to replace the demo", () => {
    setPendingImport("ana", { confirmed: true }, 1_000);
    expect(peekPendingImport(2_000)?.confirmed).toBe(true);
  });

  it("expires after 30 minutes, so a closed sign-up can't come back later", () => {
    setPendingImport("ana", {}, 1_000);
    expect(peekPendingImport(1_000 + PENDING_MAX_AGE_MS - 1)).not.toBeNull();
    expect(peekPendingImport(1_000 + PENDING_MAX_AGE_MS + 1)).toBeNull();
    // An expired one is gone for good.
    expect(storage.data.size).toBe(0);
  });

  it("ignores an older plain username, which has no time", () => {
    storage.setItem("ro:pending-import", "aorihuelam");
    expect(peekPendingImport()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it("is dropped when the visitor picks something else", () => {
    setPendingImport("ana");
    clearPendingImport();
    expect(peekPendingImport()).toBeNull();
  });

  it("is dropped on a later page while signed out, and kept on the page that asked", () => {
    setPendingImport("ana", {}, 5_000);
    dropPendingImportBefore(4_000, 6_000);
    expect(peekPendingImport(6_000)).not.toBeNull();
    dropPendingImportBefore(5_500, 6_000);
    expect(peekPendingImport(6_000)).toBeNull();
  });

  it("works without storage (private mode)", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    });
    expect(() => setPendingImport("ana")).not.toThrow();
    expect(peekPendingImport()).toBeNull();
    expect(() => clearPendingImport()).not.toThrow();
  });
});
