import { describe, expect, it } from "vitest";
import { LOCALE_TAGS, renderMsg, translator, type Locale } from "@/i18n/core";
import { guestsUntil } from "./share-until";

const say = (locale: Locale, until: Date, now: Date) => renderMsg(translator(locale).t, guestsUntil(until, now, LOCALE_TAGS[locale]));

// Friday, November 27, 2026, in the computer's own time zone, as the card reads it.
const at = (day: number, hour: number, minute = 30) => new Date(2026, 10, day, hour, minute);

describe("until when guests can see a shared shelf", () => {
  it("says only the time when it's still today", () => {
    expect(say("en", at(27, 13), at(27, 9))).toBe("Guests can see your shelf until 1:30 PM.");
    expect(say("es", at(27, 13), at(27, 9))).toBe("Los invitados pueden ver tu repisa hasta las 13:30.");
    expect(say("pt", at(27, 13), at(27, 9))).toBe("Os convidados podem ver sua estante até as 13:30.");
  });

  it("says the day and then the time past midnight, never both in one slot", () => {
    expect(say("en", at(28, 1), at(27, 21))).toBe("Guests can see your shelf until Saturday at 1:30 AM.");
    expect(say("es", at(28, 3), at(27, 21))).toBe("Los invitados pueden ver tu repisa hasta el sábado a las 3:30.");
    expect(say("pt", at(28, 3), at(27, 21))).toBe("Os convidados podem ver sua estante até sábado às 3:30.");
  });

  it("agrees with one o'clock in Spanish and Portuguese, and keeps midnight plural", () => {
    expect(say("es", at(27, 1), at(27, 0, 10))).toBe("Los invitados pueden ver tu repisa hasta la 1:30.");
    expect(say("es", at(28, 1), at(27, 21))).toBe("Los invitados pueden ver tu repisa hasta el sábado a la 1:30.");
    expect(say("pt", at(28, 1), at(27, 21))).toBe("Os convidados podem ver sua estante até sábado à 1:30.");
    expect(say("es", at(28, 0), at(27, 20))).toBe("Los invitados pueden ver tu repisa hasta el sábado a las 0:30.");
    expect(say("pt", at(28, 0), at(27, 20))).toBe("Os convidados podem ver sua estante até sábado às 0:30.");
  });
});
