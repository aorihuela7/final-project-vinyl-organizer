"use client";

import { useEffect, useState } from "react";
import { SignUpButton, useAuth } from "@clerk/nextjs";
import { useSupabase } from "@/lib/supabase/browser";
import { activeShareTokenRemote, createShareLinkRemote, revokeShareLinksRemote } from "@/lib/store/remote";
import { clearPendingImport } from "@/lib/local/pending";
import { guestsUntil } from "@/lib/share-until";
import { FRESHNESS_MS } from "@/lib/config";
import { useI18n } from "@/i18n/client";
import { LOCALE_TAGS, renderMsg } from "@/i18n/core";
import { btnDangerSm, btnPrimarySm, btnSecondarySm, card, input } from "../ui";

/**
 * Guest mode for the owner: create, copy, renew, or turn off the read-only
 * link. Guests only see the shelf while its Discogs data is less than six
 * hours old, so the card says until when, and "Update now" gives six more hours.
 * Without an account (the browser demo) it offers to sign up instead.
 */
export function ShareCard({
  signedIn,
  canSignUp = true,
  syncedAt = null,
  onUpdate,
  updating = false,
}: {
  signedIn: boolean;
  /** Clerk is there to sign up with (when it can't load, the page already says why). */
  canSignUp?: boolean;
  /** When the collection last synced with Discogs. */
  syncedAt?: string | null;
  onUpdate?: () => void;
  updating?: boolean;
}) {
  const { t, locale } = useI18n();
  const { userId } = useAuth();
  const supabase = useSupabase();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!signedIn || !supabase) return;
    let alive = true;
    activeShareTokenRemote(supabase)
      .then((tk) => alive && setToken(tk))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [signedIn, supabase]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch {
      setMessage(t("share.failed"));
    } finally {
      setBusy(false);
    }
  };

  const url = token && typeof window !== "undefined" ? `${window.location.origin}/s/${token}` : "";
  return (
    <section className={`${card} flex flex-col gap-3 p-[18px]`} aria-labelledby="share-heading">
      <h2 id="share-heading" className="font-display text-2xl text-ink">
        {t("share.title")}
      </h2>
      <p className="text-sm text-muted">{t("share.text")}</p>
      {!signedIn ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-ink">{t("share.signUp")}</p>
          {canSignUp && (
            <SignUpButton mode="modal" forceRedirectUrl="/app">
              {/* Signing up saves this demo: a collection asked for earlier (a closed sign-up) doesn't replace it. */}
              <button type="button" onClick={clearPendingImport} className={btnSecondarySm}>
                {t("share.signUpButton")}
              </button>
            </SignUpButton>
          )}
        </div>
      ) : (
        <>
          {token && (
            <div className="flex flex-wrap gap-2">
              <label htmlFor="share-url" className="sr-only">
                {t("share.label")}
              </label>
              <input id="share-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className={`${input} min-w-0 flex-1 py-1.5 text-sm`} />
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard.writeText(url).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                }
                className={btnPrimarySm}
              >
                {copied ? t("share.copied") : t("share.copy")}
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !supabase || !userId}
              onClick={() => void run(async () => setToken(await createShareLinkRemote(supabase!, userId!)))}
              className={token ? btnSecondarySm : btnPrimarySm}
            >
              {token ? t("share.new") : t("share.create")}
            </button>
            {token && (
              <button
                type="button"
                disabled={busy || !supabase}
                onClick={() =>
                  void run(async () => {
                    await revokeShareLinksRemote(supabase!);
                    setToken(null);
                    setMessage(t("share.revoked"));
                  })
                }
                className={btnDangerSm}
              >
                {t("share.revoke")}
              </button>
            )}
          </div>
          {token && <Visibility syncedAt={syncedAt} locale={LOCALE_TAGS[locale]} onUpdate={onUpdate} updating={updating} />}
          {message && (
            <p className="text-sm text-ink" role="status">
              {message}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** Until when guests can see the shelf, and a way to give it six more hours. */
function Visibility({ syncedAt, locale, onUpdate, updating }: { syncedAt: string | null; locale: string; onUpdate?: () => void; updating: boolean }) {
  const { t } = useI18n();
  const until = syncedAt ? new Date(new Date(syncedAt).getTime() + FRESHNESS_MS) : null;
  // The clock, read again every minute: an open card turns into "can't see it right now" on time.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const visible = !!until && until.getTime() > now;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
      <p className="min-w-0 flex-1">{until && visible ? `${renderMsg(t, guestsUntil(until, new Date(now), locale))} ${t("share.untilWhy")}` : t("share.expired")}</p>
      {onUpdate && (
        <button type="button" disabled={updating} onClick={onUpdate} className={btnSecondarySm}>
          {updating ? t("share.updating") : t("share.update")}
        </button>
      )}
    </div>
  );
}
