"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { LOCALES, LOCALE_CODES, LOCALE_COOKIE, LOCALE_NAMES, isLocale } from "@/i18n/core";
import { onLocaleChange, useI18n } from "@/i18n/client";
import { useSupabase } from "@/lib/supabase/browser";
import { loadPreferences, savePreferences } from "@/lib/store/preferences";
import { selectBase } from "./ui";

/**
 * The language, by its own name, in a paper pill with a chevron. Below 400 px
 * the closed pill shows the short code (ES) so the header fits a small phone;
 * the options and the select's accessible name keep the full names.
 */
export function LanguageSelect() {
  const { locale, setLocale, t } = useI18n();
  return (
    <span className="relative inline-flex">
      <label htmlFor="language-select" className="sr-only">
        {t("common.language")}
      </label>
      <select
        id="language-select"
        value={locale}
        onChange={(e) => isLocale(e.target.value) && setLocale(e.target.value)}
        className={`${selectBase} py-1.5 text-sm max-[400px]:w-[4.25rem] max-[400px]:text-transparent`}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l} className="text-ink">
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3.5 hidden items-center text-sm text-ink max-[400px]:flex">
        {LOCALE_CODES[locale]}
      </span>
    </span>
  );
}

/**
 * Keeps the language in the signed-in user's preferences: a choice made on
 * this device (the cookie) is saved; on a device without the cookie, the saved
 * choice is used.
 */
export function LocaleSync() {
  const { isSignedIn, userId } = useAuth();
  const supabase = useSupabase();
  const { locale, setLocale } = useI18n();
  const synced = useRef<string | null>(null);
  const current = useRef(locale);
  useEffect(() => {
    current.current = locale;
  }, [locale]);

  useEffect(() => {
    if (!isSignedIn || !userId || !supabase || synced.current === userId) return;
    synced.current = userId;
    const hasCookie = document.cookie.split("; ").some((c) => c.startsWith(`${LOCALE_COOKIE}=`));
    void loadPreferences(supabase)
      .then((prefs) => {
        if (!hasCookie && prefs.locale && prefs.locale !== current.current) setLocale(prefs.locale);
        else if (prefs.locale !== current.current) return savePreferences(supabase, userId, { locale: current.current });
      })
      .catch(() => {
        // Preferences are a convenience: the cookie still works.
      });
  }, [isSignedIn, userId, supabase, setLocale]);

  useEffect(() => {
    if (!isSignedIn || !userId || !supabase) return;
    return onLocaleChange((next) => {
      void savePreferences(supabase, userId, { locale: next }).catch(() => {});
    });
  }, [isSignedIn, userId, supabase]);

  return null;
}
