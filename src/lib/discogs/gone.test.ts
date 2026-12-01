import { describe, expect, it, vi } from "vitest";
import { unlessGoneTwice } from "./gone";

/** A release that takes a record added by hand away with it is believed gone only when Discogs says so twice. */
describe("a release Discogs says is gone", () => {
  const gone = new Error("gone");
  const busy = new Error("busy");
  const isGone = (err: unknown) => err === gone;

  it("isn't asked for again when Discogs sends it", async () => {
    const ask = vi.fn(async () => "release");
    expect(await unlessGoneTwice(ask, isGone)).toBe("release");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("is asked for once more, and kept when the second answer has it", async () => {
    const ask = vi.fn().mockRejectedValueOnce(gone).mockResolvedValueOnce("release");
    expect(await unlessGoneTwice(ask, isGone)).toBe("release");
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("is gone when both answers say so", async () => {
    const ask = vi.fn().mockRejectedValue(gone);
    await expect(unlessGoneTwice(ask, isGone)).rejects.toBe(gone);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("goes by the second answer when it's another refusal", async () => {
    const ask = vi.fn().mockRejectedValueOnce(gone).mockRejectedValueOnce(busy);
    await expect(unlessGoneTwice(ask, isGone)).rejects.toBe(busy);
  });

  it("isn't asked for again after any other refusal", async () => {
    const ask = vi.fn().mockRejectedValue(busy);
    await expect(unlessGoneTwice(ask, isGone)).rejects.toBe(busy);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
