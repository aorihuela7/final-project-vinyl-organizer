"use client";

import { useId, useState, type ReactNode } from "react";
import { useAuth, useClerk } from "@clerk/nextjs";
import { usernameIssue, type UsernameIssue } from "@/lib/validation";
import { pendingImportUrl, setPendingImport } from "@/lib/local/pending";
import { ZERO_START } from "@/lib/config";
import { useI18n } from "@/i18n/client";
import { AboutDiscogs } from "./about-discogs";
import { useClerkFailed } from "./use-clerk-failed";
import { LandingHero } from "./landing-hero";
import { UsernameField } from "./sample-collections";
import { btnPrimary, btnSecondary, card } from "./ui";

type Props = {
  title: string;
  /** Under the title: why the last import failed (the app's first screen). */
  notice?: ReactNode;
  /** The demo: a link (the landing page) or an action (the app's first screen). */
  demo: { href: string } | { onClick: () => void };
  onScratch: () => void;
  onImport: (username: string) => void;
  /** False until Clerk knows whether the visitor is signed in: a choice that asks to sign up waits for it. */
  ready?: boolean;
  /** Clerk couldn't load: the choices that need an account say why they wait. */
  authUnavailable?: boolean;
  signedIn: boolean;
  initialUsername?: string;
  /** False after a failed import: on small screens the drawing doesn't come between the reason and the field. */
  heroOnSmallScreens?: boolean;
};

/**
 * The ways to start, the same on the landing page and on the app's first
 * screen: the demo, starting from scratch, or a Discogs collection (yours or a
 * public one). Below lg, the example shelf comes right after the two buttons,
 * so a phone shows the product before the form; from lg, it sits on the right.
 */
export function StartChoices({ title, notice, demo, onScratch, onImport, ready = true, authUnavailable = false, signedIn, initialUsername = "", heroOnSmallScreens = true }: Props) {
  const { t } = useI18n();
  const id = useId();
  const [username, setUsername] = useState(initialUsername);
  const [error, setError] = useState<UsernameIssue | null>(null);
  const fieldId = `${id}-username`;
  const helpId = `${id}-username-help`;

  return (
    <div className="grid gap-8 lg:grid-cols-2 lg:grid-rows-[auto_auto_auto_1fr] lg:gap-x-14 lg:gap-y-6">
      <div className="flex flex-col gap-3 lg:col-start-1 lg:row-start-1">
        <h1 className="font-display text-[2rem] leading-tight text-ink sm:text-[2.5rem]">{title}</h1>
        <p className="text-lg leading-relaxed text-muted">{t("meta.pitch")}</p>
        {notice}
      </div>

      <div className="flex flex-col gap-3 lg:col-start-1 lg:row-start-2">
        {/* Full width on phones, where "Experimentar a coleção de demonstração" can be wider than a small screen. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {"href" in demo ? (
            // A full page load, not a client-side one: Next may still keep an /app visited earlier in this tab, which
            // answered its own ?start=demo long ago and wouldn't read this one.
            <a href={demo.href} className={`${btnPrimary} text-center max-sm:whitespace-normal`}>
              {t("landing.tryDemo")}
            </a>
          ) : (
            <button type="button" onClick={demo.onClick} className={`${btnPrimary} text-center max-sm:whitespace-normal`}>
              {t("landing.tryDemo")}
            </button>
          )}
          <button type="button" disabled={!ready} onClick={onScratch} className={`${btnSecondary} text-center max-sm:whitespace-normal`}>
            {t("zero.button")}
          </button>
        </div>
        <p className="text-sm text-muted">
          {t("onboarding.demoText")} {signedIn ? "" : t("landing.noAccount")}
        </p>
        <p className="text-sm text-muted">{authUnavailable ? t("zero.unavailable") : signedIn ? t("zero.noteSignedIn") : t("zero.note")}</p>
      </div>

      <div className={`lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:pt-2 ${heroOnSmallScreens ? "" : "max-lg:hidden"}`}>
        <LandingHero />
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const issue = usernameIssue(username);
          if (issue) return setError(issue);
          setError(null);
          onImport(username.trim());
        }}
        className={`${card} flex flex-col gap-2 self-start p-5 lg:col-start-1 lg:row-start-3`}
      >
        <h2 className="font-display text-lg text-ink">{t("landing.importTitle")}</h2>
        <AboutDiscogs text={t("landing.aboutDiscogs")} className="mb-1" />
        <label htmlFor={fieldId} className="text-sm font-semibold text-ink">
          {t("importForm.label")}
        </label>
        {/* On phones the button goes under the field, which then has the whole row: its example shows in full in every language. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <UsernameField
            id={fieldId}
            value={username}
            onChange={setUsername}
            invalid={!!error}
            describedBy={helpId}
            placeholder={t("importForm.placeholder")}
            className="sm:flex-1"
          />
          <button type="submit" disabled={!ready} className={`${btnPrimary} shrink-0`}>
            {t("common.import")}
          </button>
        </div>
        {/* The field's description: what the import needs, or what's wrong with what was typed. */}
        <p id={helpId} className={`text-sm ${error ? "font-semibold text-danger" : "text-muted"}`} role={error ? "alert" : undefined}>
          {error ? t(`validation.${error}`) : authUnavailable ? t("importForm.unavailable") : signedIn ? t("importForm.helpSignedIn") : t("importForm.help")}
        </p>
      </form>
    </div>
  );
}

/**
 * The landing page's choices. What to import is saved, then the app opens,
 * asking to sign up first if needed (the import job lives in the database).
 * Until Clerk knows whether the visitor is signed in, a tap would only store
 * the choice and show nothing, so those buttons wait. `signedInHint`: what
 * Clerk's cookie said with the request, so someone signed in reads their own
 * lines from the first paint instead of the ones about creating an account.
 * The app opens with a full page load: Next may still keep an /app visited
 * earlier in this tab, which reads what it was asked for only when it starts.
 */
export function LandingStartChoices({ signedInHint = false }: { signedInHint?: boolean }) {
  const { t } = useI18n();
  const { isLoaded, isSignedIn } = useAuth();
  const clerk = useClerk();
  const clerkFailed = useClerkFailed();
  const start = (username: string) => {
    if (!isLoaded) return;
    // Kept for the sign-up this opens (or this visit, signed in): only the app opened with its nonce imports it.
    const url = pendingImportUrl(setPendingImport(username));
    if (isSignedIn) window.location.assign(url);
    // The sign-up's redirect opens the app as someone else (signed in now), so even a kept /app starts again for it.
    else clerk.openSignUp({ forceRedirectUrl: url, signInForceRedirectUrl: url });
  };
  return (
    <StartChoices
      title={t("landing.title")}
      demo={{ href: "/app?start=demo" }}
      // Behind the scenes, an import of an empty Discogs collection, so the app works the same as for everyone else.
      onScratch={() => start(ZERO_START.username)}
      onImport={start}
      ready={isLoaded}
      authUnavailable={clerkFailed}
      signedIn={isLoaded ? !!isSignedIn : signedInHint}
    />
  );
}
