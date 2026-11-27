import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/errors";
import { STEP_RETRY_DELAYS_MS, onStepFailure } from "./retry";

const dropped = new TypeError("Failed to fetch");

describe("a failed import step", () => {
  it("waits as long as the server says when it was asked too fast", () => {
    expect(onStepFailure(new ApiError(429, "too_many", 4500), 0, true)).toEqual({ action: "wait", ms: 4500 });
    expect(onStepFailure(new ApiError(429, "too_many", null), 3, true)).toEqual({ action: "wait", ms: 3000 });
  });

  it("tries again after a dropped connection or a server error, waiting longer each time", () => {
    const waits = STEP_RETRY_DELAYS_MS.map((_, failures) => onStepFailure(failures % 2 ? new ApiError(503, null, null) : dropped, failures, true));
    expect(waits).toEqual([2000, 4000, 8000, 16_000, 32_000].map((ms) => ({ action: "retry", ms })));
  });

  it("stops once every try has failed (the job is saved and goes on later)", () => {
    expect(onStepFailure(dropped, STEP_RETRY_DELAYS_MS.length, true)).toEqual({ action: "lost" });
  });

  it("waits for the connection while the browser is offline, without using up a try", () => {
    expect(onStepFailure(dropped, STEP_RETRY_DELAYS_MS.length, false)).toEqual({ action: "offline" });
  });

  it("refreshes the session after a 401 (a cookie a moment late), twice at most", () => {
    expect(onStepFailure(new ApiError(401, "signed_out", null), 0, true)).toEqual({ action: "refresh" });
    expect(onStepFailure(new ApiError(401, "signed_out", null), 1, true)).toEqual({ action: "refresh" });
    expect(onStepFailure(new ApiError(401, "signed_out", null), 2, true)).toEqual({ action: "fail" });
  });

  it("gives up at once on what retrying can't fix", () => {
    expect(onStepFailure(new ApiError(404, "not_found", null), 0, true)).toEqual({ action: "fail" });
    expect(onStepFailure(new Error("Unexpected end of JSON input"), 0, true)).toEqual({ action: "fail" });
  });
});
