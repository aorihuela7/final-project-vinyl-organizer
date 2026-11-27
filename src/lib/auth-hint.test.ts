import { describe, expect, it } from "vitest";
import { knownSignedOut } from "./auth-hint";

describe("knowing a visitor is signed out before Clerk loads", () => {
  it("trusts Clerk's signed-out marker, with or without its instance suffix", () => {
    expect(knownSignedOut("locale=es; __client_uat=0")).toBe(true);
    expect(knownSignedOut("__client_uat=0; __client_uat_AbC-12=0")).toBe(true);
  });

  it("counts a browser where nobody ever signed in as signed out", () => {
    expect(knownSignedOut("")).toBe(true);
    expect(knownSignedOut("locale=pt; ro_other=1")).toBe(true);
  });

  it("waits for Clerk when a cookie says there might be a session", () => {
    expect(knownSignedOut("__client_uat=1764201234")).toBe(false);
    expect(knownSignedOut("__client_uat=0; __client_uat_AbC12=1764201234")).toBe(false);
  });

  it("isn't fooled by look-alike cookie names", () => {
    expect(knownSignedOut("x__client_uat=1764201234; __client_uat=0")).toBe(true);
  });
});
