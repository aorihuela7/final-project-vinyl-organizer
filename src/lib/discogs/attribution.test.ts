import { describe, expect, it } from "vitest";
import type { Move } from "@/lib/layout";
import { attributionHref, DISCOGS_HOME, noticeReleases } from "./attribution";

const move = (recordId: string): Move => ({ recordId, from: "0:0:0", to: "0:0:1" });
const releases: Record<string, number> = { a: 11, b: 22, c: 33 };
const releaseOf = (id: string) => releases[id];

describe("attributionHref", () => {
  it("links to the release when a spot names only one, even more than once", () => {
    expect(attributionHref([11])).toBe("https://www.discogs.com/release/11");
    expect(attributionHref([11, undefined, 11, null])).toBe("https://www.discogs.com/release/11");
  });

  it("links to Discogs itself for several releases, or none it knows", () => {
    expect(attributionHref([11, 22])).toBe(DISCOGS_HOME);
    expect(attributionHref([])).toBe(DISCOGS_HOME);
    expect(attributionHref([undefined, null])).toBe(DISCOGS_HOME);
  });
});

describe("noticeReleases", () => {
  it("names the record a notice's message talks about", () => {
    expect(noticeReleases({ releaseId: 11 }, releaseOf, false)).toEqual([11]);
  });

  it("names a single move's record, said right away", () => {
    expect(noticeReleases({ moves: [move("b")] }, releaseOf, false)).toEqual([22]);
    expect(noticeReleases({ releaseId: 11, moves: [move("b")] }, releaseOf, false)).toEqual([11, 22]);
  });

  it("names a list of moves only once it's open", () => {
    const moves = [move("a"), move("b"), move("c")];
    expect(noticeReleases({ moves }, releaseOf, false)).toEqual([]);
    expect(noticeReleases({ moves }, releaseOf, true)).toEqual([11, 22, 33]);
  });

  it("names nothing for a notice without titles, or a move whose record is gone", () => {
    expect(noticeReleases({}, releaseOf, false)).toEqual([]);
    expect(noticeReleases({ moves: [move("gone")] }, releaseOf, false)).toEqual([]);
  });
});
