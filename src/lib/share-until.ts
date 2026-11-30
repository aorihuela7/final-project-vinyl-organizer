/**
 * Until when guests can see a shared shelf, in the visitor's language: the
 * time today, or the day and then the time, each in its own slot of the
 * sentence. One slot for both read "hasta las viernes, 1:30" in Spanish.
 */
import { msg, type Msg } from "@/i18n/core";

/** `until`: when the shelf's Discogs data turns six hours old. `tag`: the BCP 47 tag for Intl ("es", "pt-BR"). */
export function guestsUntil(until: Date, now: Date, tag: string): Msg {
  const clock = new Intl.DateTimeFormat(tag, { hour: "numeric", minute: "2-digit" });
  // Spanish and Portuguese say "la 1:30" but "las 13:30": the hour on the clock picks the article, the way a count picks a plural form.
  const hour = Number(clock.formatToParts(until).find((p) => p.type === "hour")?.value);
  const vars = { time: clock.format(until), count: Number.isFinite(hour) ? hour : until.getHours() };
  if (now.toDateString() === until.toDateString()) return msg("share.untilToday", vars);
  return msg("share.untilDay", { ...vars, day: new Intl.DateTimeFormat(tag, { weekday: "long" }).format(until) });
}
