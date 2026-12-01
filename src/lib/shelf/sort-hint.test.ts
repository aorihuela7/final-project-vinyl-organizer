import { describe, expect, it } from "vitest";
import { suggestTitleLevel } from "./sort-hint";

describe("suggestTitleLevel", () => {
  it("suggests title after artist, where pressings of an album would scatter by year", () => {
    expect(suggestTitleLevel(["artist"])).toBe(true);
    expect(suggestTitleLevel(["genre", "artist"])).toBe(true);
  });

  it("stays quiet when title is a level already, artist isn't last, or no level is left", () => {
    expect(suggestTitleLevel(["artist", "title"])).toBe(false);
    expect(suggestTitleLevel(["title", "artist"])).toBe(false);
    expect(suggestTitleLevel(["artist", "year"])).toBe(false);
    // By genre alone, title next would sort each genre by title: not the advice to give.
    expect(suggestTitleLevel(["genre"])).toBe(false);
    expect(suggestTitleLevel(["genre", "label", "artist"])).toBe(false);
    expect(suggestTitleLevel([])).toBe(false);
  });
});
