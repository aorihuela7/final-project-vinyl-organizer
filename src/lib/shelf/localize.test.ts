import { describe, expect, it } from "vitest";
import { demoConfig, type StoredRecord } from "./model";
import { draftDiffers, localizeDraft, localizePlaceName, localizeShelfName, localizeShelfNames, placeSuggestionOf, samePlaceName } from "./localize";

describe("automatic shelf names in the current language", () => {
  it("translates names the app gave, keeping their size and number", () => {
    expect(localizeShelfName("Cube shelf 2×1", "es")).toBe("Estante de cubos 2×1");
    expect(localizeShelfName("Estante de cubos 5×5 (2)", "en")).toBe("Cube shelf 5×5 (2)");
    expect(localizeShelfName("Repisa de CD 1×1", "pt")).toBe("Estante de CD 1×1");
    expect(localizeShelfName("Living room", "es")).toBe("Sala");
    expect(localizeShelfName("Tower 3×5", "es")).toBe("Torre 3×5");
    expect(localizeShelfName("Custom shelf 3×3", "pt")).toBe("Móvel sob medida 3×3");
    expect(localizeShelfName("Singles", "pt")).toBe("Compactos");
  });

  it("leaves names the user wrote as they are", () => {
    for (const name of ["Jazz corner", "Cube shelf by the window", "Mi repisa 2×2", "Studio B"]) {
      expect(localizeShelfName(name, "es")).toBe(name);
    }
  });
});

describe("suggested temporary locations in the current language", () => {
  it("shows a suggested place in the current language, whatever language it was picked in", () => {
    expect(localizePlaceName("Bolso de DJ", "en")).toBe("Gig bag");
    expect(localizePlaceName("On display", "es")).toBe("En exhibición");
    expect(localizePlaceName("En exhibición", "pt")).toBe("Em exposição");
    expect(localizePlaceName("next to the turntable", "pt")).toBe("Ao lado do toca-discos");
    // Picked before the names changed: still the same suggestion.
    expect(localizePlaceName("Bolso de las fechas", "es")).toBe("Bolso de DJ");
    expect(localizePlaceName("Bolsa dos shows", "en")).toBe("Gig bag");
  });

  it("leaves places the user named as they are", () => {
    for (const name of ["Car", "Lent to Ana", "On display at the bar", "Bolso"]) expect(localizePlaceName(name, "es")).toBe(name);
    expect(placeSuggestionOf("Car")).toBeNull();
    expect(placeSuggestionOf("  Unsorted pile ")).toBe("pile");
  });

  it("knows two names are the same place: ignoring case, or the same suggestion in two languages", () => {
    expect(samePlaceName("Gig bag", "Bolso de DJ")).toBe(true);
    expect(samePlaceName("Caja de descartes", "caixa de descarte")).toBe(true);
    expect(samePlaceName("car", "Car")).toBe(true);
    expect(samePlaceName("Gig bag", "On display")).toBe(false);
    expect(samePlaceName("Car", "Bus")).toBe(false);
  });
});

describe("unsaved shelf edits across a language switch", () => {
  const single = { id: "s1", media: "vinyl", format_group: "single", artist: "A", title: "T", genre: "Rock" } as unknown as StoredRecord;
  /** The demo's shelves, as saved in English. */
  const saved = demoConfig([single]);

  it("aren't a change just because their automatic names are in the language they were started in", () => {
    // Edits started in English: a capacity changed, then put back.
    const draft = structuredClone(saved);
    draft.furniture[0]!.defaultCapacity = 70;
    draft.furniture[0]!.defaultCapacity = 80;
    const shownInSpanish = localizeShelfNames(saved, "es");
    expect(shownInSpanish.furniture.map((f) => f.name)).toEqual(["Sala", "Estudio", "Caja de singles"]);
    expect(draftDiffers(draft, shownInSpanish, "es")).toBe(false);
    // A real change still counts, and so does a name the user wrote.
    draft.furniture[0]!.defaultCapacity = 70;
    expect(draftDiffers(draft, shownInSpanish, "es")).toBe(true);
    const renamed = structuredClone(saved);
    renamed.furniture[1]!.name = "Hallway";
    expect(draftDiffers(renamed, shownInSpanish, "es")).toBe(true);
  });

  it("show their automatic names in the new language, removed shelves included, and keep the ones the user wrote", () => {
    const draft = { base: "b", config: structuredClone(saved), removed: [{ shelf: { ...saved.furniture[1]! }, at: 1 }] };
    draft.config.furniture[2]!.name = "Jazz corner";
    const spanish = localizeDraft(draft, "es");
    expect(spanish.config.furniture.map((f) => f.name)).toEqual(["Sala", "Estudio", "Jazz corner"]);
    expect(spanish.removed[0]!.shelf.name).toBe("Estudio");
    expect(spanish.base).toBe("b");
    // Nothing to translate: the same draft back.
    expect(localizeDraft(spanish, "es")).toBe(spanish);
  });
});
