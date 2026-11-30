import { describe, expect, it } from "vitest";
import { renderMsg, translator, type Locale, type Msg } from "@/i18n/core";
import type { MethodResult } from "@/lib/layout/simulate";
import { simulatorDetails, simulatorVerdict } from "./simulator-summary";

const say = (locale: Locale, m: Msg) => renderMsg(translator(locale).t, m);

function method(recordsMoved: number, extra: Partial<MethodResult> = {}): MethodResult {
  return { moves: recordsMoved, recordsMoved, direct: 0, worst: 1, overflow: 0, ...extra };
}

describe("what the purchase simulator says", () => {
  it("names the methods by what they do, never by version", () => {
    const result = { purchases: 100, naive: method(7, { direct: 95, worst: 4 }), minimum: method(5, { direct: 95, worst: 2 }) };
    expect(say("en", simulatorVerdict(result, 98))).toBe("With shelves that end up 98% full, over 100 purchases the app moves 2 fewer records than pushing forward.");
    expect(say("en", simulatorDetails(result))).toBe(
      "Went straight in, no other record moved: 95 pushing forward, 95 with the fewest moves. Most moves for one purchase: 4 and 2.",
    );
    expect(say("es", simulatorVerdict(result, "now"))).toBe("Con tus repisas como están, en 100 compras la app mueve 2 discos menos que empujando hacia adelante.");
    expect(say("pt", simulatorVerdict(result, 90))).toBe("Com estantes que terminam 90% cheias, em 100 compras o app mexe em 2 discos a menos do que empurrando para a frente.");
    for (const locale of ["en", "es", "pt"] as const) {
      const t = translator(locale).t;
      for (const text of [say(locale, simulatorVerdict(result, 98)), say(locale, simulatorDetails(result)), t("simulator.text", { count: 100 }), t("simulator.naive"), t("simulator.minimum")]) {
        expect(text).not.toMatch(/\bv[12]\b|naive|ingenua|ingênua/i);
      }
    }
  });

  it("says one record and one purchase in the singular", () => {
    const one = { purchases: 1, naive: method(2), minimum: method(1) };
    expect(say("en", simulatorVerdict(one, "now"))).toBe("With your shelves as they are, over 1 purchase the app moves 1 fewer record than pushing forward.");
    expect(say("es", simulatorVerdict(one, "now"))).toBe("Con tus repisas como están, en 1 compra la app mueve 1 disco menos que empujando hacia adelante.");
  });

  it("says when the app's method moved more, instead of calling it the same", () => {
    const result = { purchases: 100, naive: method(3), minimum: method(5) };
    expect(say("en", simulatorVerdict(result, 100))).toBe("With shelves that end up 100% full, over 100 purchases the app moves 2 more records than pushing forward.");
  });

  it("tells a tie with moves from purchases that all went straight in", () => {
    expect(say("en", simulatorVerdict({ purchases: 100, naive: method(4), minimum: method(4) }, "now"))).toBe(
      "With your shelves as they are, 100 purchases move the same number of records both ways.",
    );
    expect(say("en", simulatorVerdict({ purchases: 100, naive: method(0), minimum: method(0) }, "now"))).toBe(
      "With your shelves as they are, 100 purchases go straight in both ways: the free space absorbs them.",
    );
    // A collection of one record replays one purchase: the verb agrees with it.
    expect(say("en", simulatorVerdict({ purchases: 1, naive: method(0), minimum: method(0) }, "now"))).toBe(
      "With your shelves as they are, 1 purchase goes straight in both ways: the free space absorbs it.",
    );
    expect(say("pt", simulatorVerdict({ purchases: 1, naive: method(0), minimum: method(0) }, "now"))).toBe(
      "Com suas estantes como estão, 1 compra entra direto dos dois jeitos: o espaço livre a absorve.",
    );
  });
});
