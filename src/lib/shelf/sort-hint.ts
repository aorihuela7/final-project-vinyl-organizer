import type { SortLevel } from "@/lib/layout";

/**
 * Whether the sort order's hint suggests adding "Then by: Title". Sorted by
 * artist last (the default), an artist's records follow the fixed
 * tiebreakers, year and then title, and the year is each pressing's: a 2019
 * reissue lands between the artist's 2018 and 2020 records, away from the
 * album's first pressing. Title right after artist keeps every pressing of an
 * album together. Not suggested when title is already a level, when the user
 * put another level after artist, or when all three levels are taken.
 */
export function suggestTitleLevel(levels: readonly SortLevel[]): boolean {
  return levels.length > 0 && levels.length < 3 && levels[levels.length - 1] === "artist" && !levels.includes("title");
}
