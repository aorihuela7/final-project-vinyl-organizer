/**
 * What the "Replace your collection…?" question says, by what replaces what.
 * Three plain sentences: what goes (records added by hand can't come back),
 * what comes next (the demo brings its own shelves; starting from scratch
 * starts empty), and that nothing changes on Discogs, said only when Discogs
 * is part of both collections (starting from scratch never mentions it).
 */
import type { Translator } from "@/i18n/core";

/** A collection by where it comes from: the demo (in the account or this browser), started from scratch, or Discogs. */
export type CollectionKind = "demo" | "zero" | "discogs";

export function replaceConfirmText(t: Translator["t"], target: CollectionKind, current: CollectionKind, count: number): string {
  const lose =
    count === 0
      ? t("collection.confirmLoseShelves")
      : current === "zero"
        ? t("collection.confirmLoseAdded", { count })
        : t("collection.confirmLoseAll", { count });
  const next = t(target === "demo" ? "collection.confirmNextDemo" : target === "zero" ? "collection.confirmNextZero" : "collection.confirmNextDiscogs");
  const discogs = target === "zero" || current === "zero" ? null : t("collection.confirmDiscogs");
  return [lose, next, discogs].filter(Boolean).join(" ");
}
