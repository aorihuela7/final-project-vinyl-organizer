import { afterEach, describe, expect, it, vi } from "vitest";
import { withTimeout } from "./timeout";

afterEach(() => {
  vi.useRealTimers();
});

describe("withTimeout", () => {
  it("returns what the work returns when it finishes in time, without aborting it", async () => {
    let signal: AbortSignal | undefined;
    const result = await withTimeout(1000, async (s) => {
      signal = s;
      return "saved";
    });
    expect(result).toBe("saved");
    expect(signal?.aborted).toBe(false);
  });

  it("passes on the work's own error", async () => {
    await expect(withTimeout(1000, async () => Promise.reject(new Error("Failed to fetch")))).rejects.toThrow("Failed to fetch");
  });

  it("gives up after the time, and aborts the request still running", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const pending = withTimeout(20_000, (s) => {
      signal = s;
      return new Promise<string>(() => {});
    });
    const outcome = expect(pending).rejects.toThrow("It took too long.");
    await vi.advanceTimersByTimeAsync(19_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await outcome;
    expect(signal?.aborted).toBe(true);
  });
});
