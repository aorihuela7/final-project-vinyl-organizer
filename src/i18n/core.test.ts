import { describe, expect, it } from "vitest";
import { LOCALES, LOCALE_CODES, LOCALE_NAMES, formatNumber, msg, renderMsg, translate, translator } from "./core";

describe("translate", () => {
  it("looks up dotted keys and fills placeholders", () => {
    expect(translate("en", "importing.page", { page: 3, pages: 1725 })).toBe("Page 3 of 1,725");
  });

  it("picks the plural form from count", () => {
    expect(translate("en", "common.records", { count: 1 })).toBe("1 record");
    expect(translate("en", "common.records", { count: 2 })).toBe("2 records");
    expect(translate("en", "common.records", { count: 0 })).toBe("0 records");
  });

  it("falls back to English, then to the key", () => {
    expect(translate("pt", "common.close")).not.toBe("common.close");
    expect(translate("en", "does.not.exist")).toBe("does.not.exist");
  });

  it("leaves unknown placeholders alone", () => {
    expect(translate("en", "importing.page", { page: 1 })).toBe("Page 1 of {pages}");
  });
});

describe("formatNumber", () => {
  it("groups thousands the way each language does", () => {
    expect(formatNumber("en", 1392)).toBe("1,392");
    expect(formatNumber("es", 1392)).toBe("1.392");
    expect(formatNumber("pt", 1392)).toBe("1.392");
    expect(formatNumber("es", 999)).toBe("999");
  });

  it("makes one formatter per language and options, and keeps each one's options apart", () => {
    const Original = Intl.NumberFormat;
    let made = 0;
    Intl.NumberFormat = class extends Original {
      constructor(...args: ConstructorParameters<typeof Original>) {
        super(...args);
        made++;
      }
    } as typeof Intl.NumberFormat;
    try {
      // Options no other test uses, so nothing is made yet for them.
      const padded = { minimumIntegerDigits: 3 };
      expect(formatNumber("es", 7, padded)).toBe("007");
      expect(formatNumber("es", 1392.5, { maximumFractionDigits: 0, minimumIntegerDigits: 2 })).toBe("1.393");
      expect(formatNumber("es", 8, { ...padded })).toBe("008");
      expect(formatNumber("en", 9, padded)).toBe("009");
      expect(made).toBe(3);
    } finally {
      Intl.NumberFormat = Original;
    }
  });
});

describe("plurals", () => {
  it("pick each language's form, over and over, without mixing languages", () => {
    for (let i = 0; i < 3; i++) {
      expect(translate("en", "common.records", { count: 1 })).toBe("1 record");
      expect(translate("es", "common.records", { count: 1 })).not.toBe(translate("es", "common.records", { count: 2 }));
      expect(translate("pt", "common.records", { count: 1392 })).toContain("1.392");
    }
  });
});

describe("messages", () => {
  it("renders nested messages in the current language", () => {
    const { t } = translator("en");
    const m = msg("notices.newPlaced", { count: 3, moves: msg("notices.moves", { count: 1 }) });
    expect(renderMsg(t, m)).toBe("3 new records are on your shelf now, with 1 move.");
  });
});

describe("the language selector", () => {
  it("names every language by its own name, with a short code for small phones", () => {
    expect(LOCALES.map((l) => [LOCALE_NAMES[l], LOCALE_CODES[l]])).toEqual([
      ["English", "EN"],
      ["Español", "ES"],
      ["Português", "PT"],
    ]);
  });
});
