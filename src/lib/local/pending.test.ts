import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PENDING_MAX_AGE_MS,
  claimPendingImport,
  clearPendingImport,
  dropPendingImportBefore,
  peekPendingImport,
  pendingImportUrl,
  setPendingImport,
} from "./pending";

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

  it("waits for the sign-up it opened, whose redirect brings its nonce back, then is claimed once", () => {
    const nonce = setPendingImport("ana", {}, 1_000);
    expect(nonce).toMatch(/^[0-9a-f]{16}$/);
    expect(pendingImportUrl(nonce)).toBe(`/app?pending=${nonce}`);
    expect(peekPendingImport(2_000)).toEqual({ username: "ana", at: 1_000, confirmed: false, nonce });
    expect(claimPendingImport(nonce, 2_000)?.username).toBe("ana");
    expect(claimPendingImport(nonce, 2_000)).toBeNull();
  });

  it("is never started by a sign-in that didn't come from its sign-up, and is dropped by it", () => {
    // Someone typed a username, then closed the sign-up; the next person signs in from the header.
    setPendingImport("xuser", {}, 1_000);
    expect(claimPendingImport(null, 60_000)).toBeNull();
    expect(storage.data.size).toBe(0);
    // A redirect from another sign-up doesn't start it either.
    setPendingImport("xuser", {}, 1_000);
    expect(claimPendingImport("0123456789abcdef", 60_000)).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it("gives every sign-up its own nonce", () => {
    expect(setPendingImport("ana")).not.toBe(setPendingImport("ana"));
  });

  it("remembers that the Collection panel already asked to replace the demo", () => {
    const nonce = setPendingImport("ana", { confirmed: true }, 1_000);
    expect(claimPendingImport(nonce, 2_000)?.confirmed).toBe(true);
  });

  it("expires after 30 minutes, so a closed sign-up can't come back later", () => {
    const nonce = setPendingImport("ana", {}, 1_000);
    expect(peekPendingImport(1_000 + PENDING_MAX_AGE_MS - 1)).not.toBeNull();
    expect(claimPendingImport(nonce, 1_000 + PENDING_MAX_AGE_MS + 1)).toBeNull();
    // An expired one is gone for good.
    expect(storage.data.size).toBe(0);
  });

  it("ignores older entries: a plain username, or one without a nonce", () => {
    storage.setItem("ro:pending-import", "aorihuelam");
    expect(peekPendingImport()).toBeNull();
    storage.setItem("ro:pending-import", JSON.stringify({ username: "ana", at: Date.now(), confirmed: false }));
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
    expect(claimPendingImport("abc")).toBeNull();
    expect(() => clearPendingImport()).not.toThrow();
  });
});
