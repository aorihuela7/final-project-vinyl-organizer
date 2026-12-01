import { describe, expect, it } from "vitest";
import en from "./en.json";
import es from "./es.json";
import pt from "./pt.json";
import { genreName, keysOf, translate } from "./core";
import { APP_NAME } from "@/lib/config";

function leaf(dict: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined), dict);
}

function placeholders(value: unknown): string[] {
  const text = typeof value === "string" ? value : value && typeof value === "object" ? Object.values(value as Record<string, string>).join(" ") : "";
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort();
}

const english = keysOf(en);

describe.each([
  ["es", es],
  ["pt", pt],
])("the %s dictionary", (_name, dict) => {
  it("has every key of the English one, and no others", () => {
    expect(keysOf(dict).sort()).toEqual([...english].sort());
  });

  it("uses the same placeholders as English for every key", () => {
    for (const key of english) expect({ key, vars: placeholders(leaf(dict, key)) }).toEqual({ key, vars: placeholders(leaf(en, key)) });
  });

  it("gives every plural entry a singular and a plural form", () => {
    for (const key of english) {
      const value = leaf(dict, key);
      if (value && typeof value === "object") expect(Object.keys(value).sort(), key).toEqual(["one", "other"]);
    }
  });
});

describe.each([
  ["en", en],
  ["es", es],
  ["pt", pt],
])("the %s strings", (_name, dict) => {
  it("never join their parts with a middle dot", () => {
    expect(keysOf(dict).filter((key) => JSON.stringify(leaf(dict, key)).includes("·"))).toEqual([]);
  });

  it("never write the app's name out: it comes from APP_NAME through {app}", () => {
    expect(keysOf(dict).filter((key) => JSON.stringify(leaf(dict, key)).includes(APP_NAME))).toEqual([]);
  });
});

describe("translations", () => {
  it("formats numbers and plurals per language", () => {
    expect(translate("es", "common.records", { count: 1392 })).toBe("1.392 discos");
    expect(translate("pt", "common.records", { count: 1 })).toBe("1 disco");
    expect(translate("pt", "common.records", { count: 0 })).toBe("0 discos");
    expect(translate("en", "common.records", { count: 1392 })).toBe("1,392 records");
  });

  it("words the shelf builder's counts right for one and for many", () => {
    // A shelf's card: what it holds and how many compartments (cubes on CD shelves built from cubes).
    expect(translate("en", "builder.cardLine", { media: "LPs (12″ and 10″)", count: 1 })).toBe("LPs (12″ and 10″), 1 compartment");
    expect(translate("es", "builder.cardLineCubes", { media: "CD", count: 25 })).toBe("CD, 25 cubos");
    expect(translate("pt", "builder.cardSection", { line: "LPs (12″ e 10″), 16 nichos", section: "Jazz" })).toBe("LPs (12″ e 10″), 16 nichos, seção Jazz");
    // Totals: "1 LP", not "1 LPs"; "1 compartment × 1 record".
    expect(translate("en", "builder.thisHolds.lp", { count: 1 })).toBe("This shelf holds 1 LP");
    expect(translate("es", "builder.thisHolds.single", { count: 300 })).toBe("En esta repisa caben 300 singles");
    const oneRecord = translate("en", "common.records", { count: 1 });
    expect(translate("en", "builder.arithmetic", { count: 1, open: 1, capacity: oneRecord })).toBe("1 compartment × 1 record");
    // With thickness by format, records and the places they take stay apart.
    const taken = translate("en", "map.places", { count: 1022 });
    expect(translate("en", "builder.fillTaken", { media: "LPs", count: 871, taken, pct: 91, total: 1120 })).toBe("LPs: your 871 records take 1,022 places, 91% of 1,120");
    expect(translate("pt", "builder.wontFitPlaces", { count: 1, slack: 10 })).toBe("Falta 1 lugar para deixar 10% de espaço livre. Adicione nichos ou aumente a capacidade.");
    expect(translate("es", "builder.wontFit", { count: 1, slack: 10 })).toBe("1 disco no va a caber con 10% de espacio libre. Agrega compartimientos o sube la capacidad.");
    expect(translate("en", "builder.fillEmpty", { media: "Singles (7″)", count: 300 })).toBe("Singles (7″): 300 places, all free for now");
    expect(translate("en", "app.buildText", { count: 1 })).toMatch(/^1 record imported\./);
  });

  it("names a rail's collection without saying whose, so it reads right to a guest too", () => {
    expect(translate("en", "rail.label", { media: translate("en", "mediaShort.lp"), first: "A", last: "Z" })).toBe("The LPs from A to Z");
    expect(translate("es", "rail.label", { media: translate("es", "mediaShort.single"), first: "B", last: "Z" })).toBe("Los singles de B a Z");
    expect(translate("pt", "rail.label", { media: translate("pt", "mediaShort.cd"), first: "A", last: "Y" })).toBe("Os CDs de A a Y");
  });

  it("says how full a compartment is with the noun its capacity takes", () => {
    expect(translate("en", "map.compartmentHolds", { held: 1, count: 1 })).toBe("1 of 1 record");
    expect(translate("en", "map.compartmentHolds", { held: 3, count: 80 })).toBe("3 of 80 records");
    expect(translate("es", "compartment.places", { held: 1, count: 1 })).toBe("1 de 1 lugar");
    expect(translate("pt", "compartment.places", { held: 7, count: 10 })).toBe("7 de 10 lugares");
  });

  it("translates the 15 Discogs genres and keeps unknown ones as they are", () => {
    expect(genreName("es", "Folk, World, & Country")).toBe("Folk, world y country");
    expect(genreName("pt", "Stage & Screen")).toBe("Cinema e teatro");
    expect(genreName("en", "Funk / Soul")).toBe("Funk / Soul");
    expect(genreName("es", "Something New")).toBe("Something New");
  });
});
