"use client";

import { useRef, useState } from "react";
import { replacesCollection } from "@/lib/import/replace";
import { replaceConfirmText } from "@/lib/import/confirm";
import { ZERO_START, isZeroStart } from "@/lib/config";
import { UsernameField } from "../sample-collections";
import { usernameIssue } from "@/lib/validation";
import { useI18n } from "@/i18n/client";
import { Banner, btnDangerSm, btnPrimary, btnSecondarySm, btnText, card } from "../ui";
import type { ShelfApp } from "./use-shelf-app";
import { passFocus } from "./pass-focus";

/**
 * Which collection this is, and a way to import another one. One collection per
 * user: a new import replaces the current collection and its shelves.
 */
export function CollectionPanel({ app }: { app: ShelfApp }) {
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // The confirmation takes the form's place: focus goes to its Cancel (the safe answer), and back to what opened it
  // (the field, Import, or "Start from scratch instead") when it's cancelled.
  const opener = useRef<"field" | "import" | "zero">("field");
  const importButton = useRef<HTMLButtonElement>(null);
  const zeroButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  const count = app.data?.records.length ?? 0;
  const collection = app.data?.collection ?? null;
  const isDemo = app.mode === "local" || collection?.source === "demo";
  // "Start from scratch" is an empty Discogs collection behind the scenes; its username never shows.
  const fromScratch = !isDemo && isZeroStart(collection?.discogs_username);
  // Without an account, another collection waits for Clerk's sign-up: not before Clerk loads, nor when it can't.
  const signUpWaits = app.mode === "local" && !app.authReady;
  const summary =
    app.mode === "local"
      ? t("collection.demoLocal", { count })
      : isDemo
        ? t("collection.demo", { count })
        : fromScratch
          ? t("collection.zero", { count })
          : t("collection.discogs", { count, username: collection?.discogs_username ?? "?" });

  return (
    <section aria-labelledby="collection-heading" className={`${card} p-[18px]`}>
      <h2 id="collection-heading" className="font-display text-lg text-ink">
        {t("collection.title")}
      </h2>
      <p className="mt-1 text-sm text-muted">{summary}</p>

      {confirming === null ? (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const issue = usernameIssue(username);
            if (issue) return setError(t(`validation.${issue}`));
            const name = username.trim();
            if (app.mode === "remote" && !replacesCollection(collection, { source: "discogs", discogs_username: name })) {
              return setError(t("collection.already"));
            }
            setError(null);
            const from = document.activeElement;
            opener.current = from === importButton.current ? "import" : "field";
            passFocus(from, () => cancelButton.current);
            setConfirming(name);
          }}
          className="mt-3"
        >
          <label htmlFor="replace-username" className="block text-sm text-ink">
            {isDemo ? t("collection.importOwn") : t("collection.importOther")}
          </label>
          {/* On phones the button goes under the field, as on the landing page: the field's placeholder shows in full. */}
          <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-start">
            <UsernameField
              id="replace-username"
              value={username}
              onChange={setUsername}
              placeholder={t("collection.placeholder")}
              invalid={!!error}
              describedBy={error ? "replace-username-error" : undefined}
              className="sm:flex-1"
            />
            <button ref={importButton} type="submit" disabled={!!app.syncJob || app.busy || signUpWaits} className={btnPrimary}>
              {t("common.import")}
            </button>
          </div>
          {app.syncJob && <p className="mt-1 text-xs text-muted">{t("collection.waitSync")}</p>}
          {app.mode === "local" && app.authUnavailable && <p className="mt-1 text-xs text-muted">{t("importForm.unavailable")}</p>}
          {error && (
            <p id="replace-username-error" role="alert" className="mt-1 text-sm font-semibold text-danger">
              {error}
            </p>
          )}
          {!fromScratch && (
            <button
              ref={zeroButton}
              type="button"
              disabled={!!app.syncJob || app.busy || signUpWaits}
              onClick={(e) => {
                setError(null);
                opener.current = "zero";
                passFocus(e.currentTarget, () => cancelButton.current);
                setConfirming(ZERO_START.username);
              }}
              className={`${btnText} mt-2 -ml-2`}
            >
              {t("collection.startZero")}
            </button>
          )}
        </form>
      ) : (
        <Banner tone="warning" role="alert" className="mt-3">
          <p className="font-semibold">{isZeroStart(confirming) ? t("collection.confirmZeroTitle") : t("collection.confirmTitle", { username: confirming })}</p>
          <p className="mt-1">{replaceConfirmText(t, isZeroStart(confirming) ? "zero" : "discogs", isDemo ? "demo" : fromScratch ? "zero" : "discogs", count)}</p>
          {app.mode === "local" && <p className="mt-1">{t("collection.accountFirst")}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={signUpWaits}
              onClick={() => {
                // Confirmed here: after signing up, the app doesn't ask again.
                app.importDiscogs(confirming, { confirmed: true });
                setConfirming(null);
                setUsername("");
              }}
              className={btnDangerSm}
            >
              {t("collection.replace")}
            </button>
            <button
              ref={cancelButton}
              type="button"
              onClick={(e) => {
                const back = opener.current;
                const field = () => document.getElementById("replace-username");
                // What opened it, or the field when that button waits (an update running).
                passFocus(e.currentTarget, () => (back === "zero" ? zeroButton.current : back === "import" ? importButton.current : field()), field);
                setConfirming(null);
              }}
              className={btnSecondarySm}
            >
              {t("common.cancel")}
            </button>
          </div>
        </Banner>
      )}
    </section>
  );
}
