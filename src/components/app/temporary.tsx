"use client";

import { useEffect, useRef, useState } from "react";
import { displayArtist } from "@/lib/layout";
import { PLACE_SUGGESTIONS, localizePlaceName, placeSuggestionOf } from "@/lib/shelf/localize";
import type { StoredRecord, TempLocation } from "@/lib/shelf/model";
import { useI18n } from "@/i18n/client";
import { Banner, btnPrimarySm, btnSecondarySm, btnSecondarySmWrap, btnText, card, input } from "../ui";

/**
 * "Where is it going?": the places already used, a few suggestions, or a new
 * name. Every name shows in the current language (a place picked as "Bolso de
 * DJ" reads "Gig bag" in English), and a suggestion already used isn't offered twice.
 */
export function TakeOutChooser({
  locations,
  busy,
  onChoose,
  onCancel,
}: {
  locations: TempLocation[];
  busy: boolean;
  onChoose: (name: string) => void;
  onCancel: () => void;
}) {
  const { t, locale } = useI18n();
  const [name, setName] = useState("");
  const usedSuggestions = new Set(locations.map((l) => placeSuggestionOf(l.name)));
  const shown = [
    ...locations.map((l) => localizePlaceName(l.name, locale)),
    ...PLACE_SUGGESTIONS.filter((s) => !usedSuggestions.has(s)).map((s) => t(`temp.suggestions.${s}`)),
  ];
  // The same name twice (a place picked in two languages before names followed the language) is offered once.
  const options = shown.filter((option, i) => shown.findIndex((o) => o.toLocaleLowerCase() === option.toLocaleLowerCase()) === i);
  return (
    <div className="flex flex-col gap-2 rounded-card border border-input-line p-3">
      <p className="text-sm font-semibold text-ink">{t("temp.chooseTitle")}</p>
      <ul className="flex flex-wrap gap-1.5">
        {/* A name the user typed can be long: its pill wraps instead of widening the card. */}
        {options.map((option) => (
          <li key={option} className="max-w-full">
            <button type="button" disabled={busy} onClick={() => onChoose(option)} className={btnSecondarySmWrap}>
              {option}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onChoose(name);
        }}
      >
        <label htmlFor="temp-location-name" className="sr-only">
          {t("temp.elsewhere")}
        </label>
        <input
          id="temp-location-name"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("temp.otherPlaceholder")}
          className={`${input} min-w-40 flex-1 py-1.5 text-sm`}
        />
        <button type="submit" disabled={busy || !name.trim()} className={btnPrimarySm}>
          {t("temp.confirm")}
        </button>
        <button type="button" onClick={onCancel} className={btnText}>
          {t("common.cancel")}
        </button>
      </form>
    </div>
  );
}

/** Shown in the record card while the record is out: where it is, and where it goes back (`place`, its compartment). */
export function OutBanner({ location, place, busy, onPutBack }: { location: TempLocation; place: string | null; busy: boolean; onPutBack?: () => void }) {
  const { t, locale } = useI18n();
  return (
    <Banner className="mx-[18px] flex flex-wrap items-center justify-between gap-2">
      {/* Gets focus right after "Take it out", so the message is read and seen where the choice was made. */}
      <span tabIndex={-1} data-out-banner className="min-w-[12rem] flex-1 rounded-[3px]">
        <strong className="block">{t("temp.outBanner", { location: localizePlaceName(location.name, locale) })}</strong>
        {/* Named, not "the compartment above": at the shelf, with the record in hand, "above" reads as one row up.
            A guest (a shared shelf, no "Put it back") only needs where it goes back. */}
        {place && <span className="text-muted">{t(onPutBack ? "temp.outHint" : "temp.outHintGuest", { place })}</span>}
      </span>
      {onPutBack && (
        <button type="button" disabled={busy} onClick={onPutBack} className={btnPrimarySm}>
          {t("temp.putBackButton")}
        </button>
      )}
    </Banner>
  );
}

/**
 * Every record that's out, by place, with "Put it back". A record put back
 * from here keeps its row, now saying where it goes, until the map is left:
 * the notice at the top of the page says it too, but out of view.
 */
export function OutOfShelfPanel({
  records,
  locations,
  busy,
  placeOf,
  onPutBack,
  onShow,
}: {
  records: StoredRecord[];
  locations: TempLocation[];
  busy: boolean;
  /** Where a record goes back (its compartment), or null when it's off the map. */
  placeOf: (id: string) => string | null;
  /** Resolves to whether it worked. */
  onPutBack: (id: string) => Promise<boolean>;
  onShow: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  // Put back from here: each record with the place it was in, so its row stays in that group.
  const [returned, setReturned] = useState<ReadonlyMap<string, string>>(() => new Map());
  const list = useRef<HTMLDivElement>(null);
  // Focus goes to the row's "Back on the shelf" once it's drawn (the button pressed is gone).
  const focusBack = useRef<string | null>(null);
  useEffect(() => {
    const id = focusBack.current;
    const note = id ? list.current?.querySelector<HTMLElement>(`[data-back-note="${CSS.escape(id)}"]`) : null;
    if (!note) return;
    focusBack.current = null;
    note.focus({ preventScroll: true });
  });

  const out = records.filter((r) => r.temp_location_id);
  const backFrom = (r: StoredRecord) => (r.temp_location_id ? null : (returned.get(r.id) ?? null));
  const shown = records.filter((r) => r.temp_location_id || backFrom(r));
  if (shown.length === 0) return null;
  // By place, as named in the current language: a place picked in two languages (before names followed the language) is one group.
  const groups = new Map<string, { key: string; name: string; ids: Set<string> }>();
  for (const l of locations) {
    const name = localizePlaceName(l.name, locale);
    const group = groups.get(name.toLocaleLowerCase()) ?? { key: l.id, name, ids: new Set<string>() };
    group.ids.add(l.id);
    groups.set(name.toLocaleLowerCase(), group);
  }
  const byPlace = [...groups.values()]
    .map(({ key, name, ids }) => ({ key, name, items: shown.filter((r) => ids.has(r.temp_location_id ?? backFrom(r) ?? "")) }))
    .filter((g) => g.items.length > 0);
  const putBack = async (r: StoredRecord) => {
    const from = r.temp_location_id;
    if (!from || !(await onPutBack(r.id))) return;
    // Off the map there's no place to name: the row just goes.
    if (!placeOf(r.id)) return;
    setReturned((m) => new Map(m).set(r.id, from));
    focusBack.current = r.id;
  };
  return (
    <details className={`${card} p-3`} open={out.length <= 3}>
      <summary className="cursor-pointer font-display text-lg text-ink">{out.length > 0 ? t("temp.panelTitle", { count: out.length }) : t("temp.allBack")}</summary>
      <div ref={list} className="mt-2 grid gap-3">
        {byPlace.map(({ key, name, items }) => (
          <section key={key} aria-label={name}>
            <h3 className="mb-1 border-b-2 border-brass pb-0.5 text-[13px] font-semibold text-muted">{name}</h3>
            <ul className="grid gap-1">
              {items.map((r) => {
                const place = backFrom(r) ? placeOf(r.id) : null;
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-semibold text-ink">{displayArtist(r.artist)}</span>
                      <span className="text-muted">, {r.title}</span>
                    </span>
                    <button type="button" onClick={() => onShow(r.id)} className={btnText}>
                      {t("temp.show")}
                    </button>
                    {place ? (
                      <p tabIndex={-1} data-back-note={r.id} className="basis-full rounded-[3px] font-semibold text-ink">
                        {t("temp.backHere", { place })}
                      </p>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => void putBack(r)} className={btnSecondarySm}>
                        {t("temp.putBackButton")}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}
