import { describe, expect, it } from "vitest";
import { localizePlaceName, localizeShelfName, placeSuggestionOf, samePlaceName } from "./localize";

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
