/**
 * Shelf names the app gives on its own ("Cube shelf 2×1", "CD shelf 1×1 (2)",
 * "Living room") are stored in the language they were created in. They're
 * shown in the current language: a name made of an automatic name in any of
 * the three languages, plus an optional size and number, is translated; any
 * other name (one the user wrote) is shown as it is. The same goes for the
 * temporary locations "Take it out…" suggests ("Gig bag", "On display").
 */
import { LOCALES, translate, type Locale, type MessageKey } from "@/i18n/core";
import { sameShelfConfig, type FurnitureConfig, type ShelfConfig } from "./model";

/** Automatic names, without their size: a key, and how to read its base from the translation. */
const AUTOMATIC: Array<{ key: MessageKey; base: (text: string) => string }> = [
  ...(["builder.cubeShelf", "builder.suggestedSingles", "builder.suggestedCds", "demo.living", "demo.studio", "demo.singles", "templates.crates", "templates.record_box"] as const).map(
    (key) => ({ key, base: (text: string) => text }),
  ),
  // Template names that carry a size ("Tower 1×5"): the base is the name without it.
  ...(["templates.low_2x4", "templates.tower_1x5"] as const).map((key) => ({ key, base: (text: string) => text.replace(/ \d+×\d+$/, "") })),
  { key: "builder.customName", base: (text: string) => text.replace(/ ?\{size\}/, "") },
];

let lookup: Map<string, (typeof AUTOMATIC)[number]> | null = null;
function automaticNames() {
  if (lookup) return lookup;
  lookup = new Map();
  for (const entry of AUTOMATIC) for (const locale of LOCALES) lookup.set(entry.base(translate(locale, entry.key)).toLocaleLowerCase(), entry);
  return lookup;
}

export function localizeShelfName(name: string, locale: Locale): string {
  const match = /^(.*?)( \d+×\d+)?( \(\d+\))?$/.exec(name.trim());
  if (!match) return name;
  const entry = automaticNames().get(match[1]!.toLocaleLowerCase());
  if (!entry) return name;
  return `${entry.base(translate(locale, entry.key))}${match[2] ?? ""}${match[3] ?? ""}`;
}

/** The same shelves with their automatic names in `locale`. */
export function localizeShelfNames(config: ShelfConfig, locale: Locale): ShelfConfig {
  let changed = false;
  const furniture = config.furniture.map((f) => {
    const name = localizeShelfName(f.name, locale);
    if (name === f.name) return f;
    changed = true;
    return { ...f, name };
  });
  return changed ? { ...config, furniture } : config;
}

/**
 * Unsaved edits in Shelves & order with their automatic names in `locale`,
 * removed shelves included: done once when the language changes (or when
 * edits kept from before come back), never while a name is being typed.
 */
export function localizeDraft<D extends { config: ShelfConfig; removed: ReadonlyArray<{ shelf: FurnitureConfig; at: number }> }>(draft: D, locale: Locale): D {
  const config = localizeShelfNames(draft.config, locale);
  let changed = config !== draft.config;
  const removed = draft.removed.map((r) => {
    const name = localizeShelfName(r.shelf.name, locale);
    if (name === r.shelf.name) return r;
    changed = true;
    return { ...r, shelf: { ...r.shelf, name } };
  });
  return changed ? { ...draft, config, removed } : draft;
}

/**
 * Whether unsaved edits differ from the saved shelves, as both read in
 * `locale`: edits started before a language switch keep the automatic names
 * of the old language, which isn't a change of their own.
 */
export function draftDiffers(draft: ShelfConfig, saved: ShelfConfig, locale: Locale): boolean {
  return !sameShelfConfig(localizeShelfNames(draft, locale), localizeShelfNames(saved, locale));
}

/**
 * Temporary locations work the same way: the places "Take it out…" suggests
 * are stored in the language they were picked in, and shown in the current
 * one; a place the user named is shown as written.
 */
export const PLACE_SUGGESTIONS = ["turntable", "gigBag", "discards", "display", "pile"] as const;
export type PlaceSuggestion = (typeof PLACE_SUGGESTIONS)[number];

/** Names a suggestion had before, still stored for places picked back then. */
const RETIRED_PLACE_NAMES: Partial<Record<PlaceSuggestion, string[]>> = { gigBag: ["Bolso de las fechas", "Bolsa dos shows"] };

let placeLookup: Map<string, PlaceSuggestion> | null = null;
function placeSuggestions() {
  if (placeLookup) return placeLookup;
  placeLookup = new Map();
  for (const key of PLACE_SUGGESTIONS) {
    for (const locale of LOCALES) placeLookup.set(translate(locale, `temp.suggestions.${key}`).toLocaleLowerCase(), key);
    for (const name of RETIRED_PLACE_NAMES[key] ?? []) placeLookup.set(name.toLocaleLowerCase(), key);
  }
  return placeLookup;
}

/** Which suggestion a place's name is, in any language (ignoring case and outer spaces), or null for a name the user wrote. */
export function placeSuggestionOf(name: string): PlaceSuggestion | null {
  return placeSuggestions().get(name.trim().toLocaleLowerCase()) ?? null;
}

/** A temporary location's name in `locale`: "Bolso de DJ" reads "Gig bag" in English; "Car" stays "Car". */
export function localizePlaceName(name: string, locale: Locale): string {
  const key = placeSuggestionOf(name);
  return key ? translate(locale, `temp.suggestions.${key}`) : name;
}

/** Whether two names are the same place: equal ignoring case, or the same suggestion in any two languages. */
export function samePlaceName(a: string, b: string): boolean {
  if (a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()) return true;
  const key = placeSuggestionOf(a);
  return key !== null && key === placeSuggestionOf(b);
}
