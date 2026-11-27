"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPreferences, savePreferences, type TourStatus } from "@/lib/store/preferences";
import { mediaInShelfOrder, type MediaView, type ShelfConfig } from "@/lib/shelf/model";
import { tourSample, tourStepIds, type TourSample, type TourStepId } from "@/lib/tour";
import { railKind } from "@/lib/visual/rail";
import { useI18n } from "@/i18n/client";
import { Banner, btnPrimary, btnPrimarySm, btnSecondary, btnSecondarySm } from "../ui";
import { Sheet } from "./sheet";

const LOCAL_KEY = "ro:tour";

export type TourStep = {
  id: TourStepId;
  /** The element to point at: a CSS selector, or a function that finds it. None for the closing step. */
  target?: string | (() => Element | null);
  /** The text, when it isn't tour.steps.{id}.text as it is (the rail's names its letters, genres, or decades). */
  text?: string;
  /** The element appears a moment after the step opens (the record card): wait before pointing at it. */
  wait?: boolean;
};

/**
 * The tour's steps on the owner's map or a guest's shelf, pointing at the real
 * elements: the search, the example record (a column next to the map on
 * larger screens, a sheet on phones), its rail, its compartment, and, for the
 * owner, "Add a new record" and Shelves & order.
 */
export function useTourSteps(who: "owner" | "guest", views: readonly MediaView[], config: ShelfConfig | null, wide: boolean): { steps: TourStep[]; sample: TourSample | null } {
  const { t } = useI18n();
  const sample = config ? tourSample(views, mediaInShelfOrder(config.furniture)) : null;
  const railText = t("tour.steps.rail.text", { part: t(`tour.railPart.${railKind(config?.settings.sortLevels[0] ?? "artist")}`) });
  const target = (id: TourStepId): TourStep["target"] => {
    switch (id) {
      case "search":
        return '[data-tour="search"]';
      case "record":
        return wide ? '[data-tour="record"]' : "[data-sheet]";
      case "rail":
        return sample ? `[data-map] [data-media="${sample.media}"] nav[data-tour="rail"]` : '[data-map] nav[data-tour="rail"]';
      case "compartment":
        // The example record's compartment, with its outline; the first one on an empty map.
        return () => (sample ? document.querySelector(`[data-map] [data-slot="${CSS.escape(sample.slotId)}"]`) : null) ?? document.querySelector("[data-map] [data-slot]");
      case "add":
        return '[data-tour="add"]';
      case "setup":
        return '[data-tour="setup"]';
      case "done":
        return undefined;
    }
  };
  const steps = tourStepIds(who, !!sample).map((id) => ({ id, target: target(id), wait: id === "record", text: id === "rail" ? railText : undefined }));
  return { steps, sample };
}

/**
 * Where focus goes when the tour ends and what started it is gone (the offer
 * closed): the search field, where the tour began. On touch screens Help
 * instead, so the keyboard doesn't pop up over the shelf.
 */
function fallbackFocus(): HTMLElement | null {
  const fine = window.matchMedia("(pointer: fine)").matches;
  return document.querySelector<HTMLElement>(fine ? '[data-tour="search"] input' : '[data-tour="help"]');
}

function readLocal(): TourStatus | null {
  try {
    const v = localStorage.getItem(LOCAL_KEY);
    return v === "offered" || v === "accepted_pending" || v === "completed" || v === "dismissed" ? v : null;
  } catch {
    return null;
  }
}

function writeLocal(status: TourStatus) {
  try {
    localStorage.setItem(LOCAL_KEY, status);
  } catch {
    // The tour just gets offered again next time.
  }
}

/**
 * Whether to offer the tour, wait for the shelf, or run it. The state lives
 * in localStorage for the accountless demo and in user_preferences when signed in.
 */
export function useTourState({
  mode,
  userId,
  supabase,
  ready,
  hasMap,
}: {
  mode: "local" | "remote" | null;
  userId: string | null | undefined;
  supabase: SupabaseClient | null;
  /** The app finished loading (a shelf, onboarding, or an import on screen). */
  ready: boolean;
  hasMap: boolean;
}) {
  const [status, setStatusState] = useState<TourStatus | null | undefined>(undefined);
  const [active, setActive] = useState(false);
  const loadedFor = useRef<string | null>(null);

  // Load the saved status once per mode and user.
  useEffect(() => {
    if (!mode || (mode === "remote" && (!supabase || !userId))) return;
    const key = mode === "remote" ? `remote:${userId}` : "local";
    if (loadedFor.current === key) return;
    loadedFor.current = key;
    if (mode === "local") {
      void Promise.resolve().then(() => setStatusState(readLocal()));
      return;
    }
    void loadPreferences(supabase!)
      .then(async (prefs) => {
        let saved = prefs.tourStatus;
        // A visitor who answered in the demo before signing up isn't asked again.
        const local = readLocal();
        if (!saved && local && local !== "offered") {
          saved = local;
          await savePreferences(supabase!, userId!, { tourStatus: local }).catch(() => {});
        }
        setStatusState(saved);
      })
      .catch(() => setStatusState("dismissed"));
  }, [mode, supabase, userId]);

  const setStatus = useCallback(
    (next: TourStatus) => {
      setStatusState(next);
      if (mode === "remote" && supabase && userId) void savePreferences(supabase, userId, { tourStatus: next }).catch(() => {});
      else writeLocal(next);
    },
    [mode, supabase, userId],
  );

  // Offer it the first time: the first demo visit, or right after signing up.
  const offer = ready && status === null && !active;
  // "Show me around" before the first map: start as soon as the shelf is ready.
  const waiting = status === "accepted_pending" && !hasMap;
  const start = useCallback(() => setActive(true), []);
  useEffect(() => {
    if (status === "accepted_pending" && hasMap && ready && !active) {
      const timer = setTimeout(() => setActive(true), 600);
      return () => clearTimeout(timer);
    }
  }, [status, hasMap, ready, active]);

  // Stable, so callers can use it in effects.
  const accept = useCallback(() => {
    if (hasMap) {
      setStatus("offered");
      setActive(true);
    } else setStatus("accepted_pending");
  }, [hasMap, setStatus]);

  return {
    offer,
    waiting,
    active,
    accept,
    decline: () => setStatus("dismissed"),
    start,
    end: (finished: boolean) => {
      setActive(false);
      setStatus(finished ? "completed" : "dismissed");
    },
  };
}

/** "Want a quick tour?" */
export function TourOffer({ onAccept, onDecline }: { onAccept: () => void; onDecline: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet title={t("tour.offerTitle")} onClose={onDecline} labelledBy="tour-offer-title">
      <div className="flex flex-col gap-4">
        <p className="text-ink">{t("tour.offerText")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onAccept} className={btnPrimary} autoFocus>
            {t("tour.showMe")}
          </button>
          <button type="button" onClick={onDecline} className={btnSecondary}>
            {t("tour.notNow")}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export function TourWaiting() {
  const { t } = useI18n();
  return <Banner>{t("tour.waiting")}</Banner>;
}

type Rect = { top: number; left: number; width: number; height: number };
const PAD = 8;

/**
 * The tour itself: a spotlight around the real element and a popover next to
 * it, with Back, Next, Skip, and progress. Focus moves into the popover and
 * stays on Next while each new step is read out, Esc closes, the arrow keys
 * move between steps, and focus returns at the end. `onStep` tells the page
 * which step is open, so it can show what the step talks about.
 */
export function TourOverlay({ steps, onEnd, onStep }: { steps: TourStep[]; onEnd: (finished: boolean) => void; onStep?: (id: TourStepId) => void }) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const popover = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const step = steps[index]!;
  const last = index === steps.length - 1;
  // The steps come from the parent and are rebuilt on every render; effects read the latest ones by index.
  const stepsRef = useRef(steps);
  const onStepRef = useRef(onStep);
  useLayoutEffect(() => {
    stepsRef.current = steps;
    onStepRef.current = onStep;
  });

  useEffect(() => {
    returnTo.current = document.activeElement as HTMLElement | null;
    return () => {
      // Back to what started the tour (Help); when it's gone (the offer closed), somewhere useful rather than the page.
      const opener = returnTo.current;
      (opener && opener !== document.body && opener.isConnected ? opener : fallbackFocus())?.focus();
    };
  }, []);

  // Open each step, then find and frame its element.
  useLayoutEffect(() => {
    const step = stepsRef.current[index]!;
    onStepRef.current?.(step.id);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const find = () => (typeof step.target === "function" ? step.target() : step.target ? document.querySelector(step.target) : null);
    const measure = () => {
      const el = find();
      if (!el) return setRect(null);
      const r = el.getBoundingClientRect();
      setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
    };
    // The element may appear a moment later (the record card opens with its step).
    const timer = setTimeout(() => {
      find()?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      measure();
      nextButton.current?.focus();
    }, step.wait ? 350 : 30);
    const onMove = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [index]);

  // Ending is decided here, not inside a state updater (that would update the parent while rendering).
  const go = useCallback(
    (delta: number) => {
      const next = index + delta;
      if (next >= steps.length) onEnd(true);
      else setIndex(Math.max(0, next));
    },
    [index, steps.length, onEnd],
  );

  // Keys in the capture phase, so an open sheet underneath doesn't also react to Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onEnd(false);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        go(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        go(-1);
      } else if (e.key === "Tab" && popover.current) {
        e.stopPropagation();
        const focusable = Array.from(popover.current.querySelectorAll<HTMLElement>("button"));
        const first = focusable[0];
        const lastEl = focusable[focusable.length - 1];
        if (!first || !lastEl) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          first.focus();
        } else if (!popover.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, onEnd]);

  // Place the popover below the element when there's room, otherwise above; centered when there's no element.
  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  const width = Math.min(340, vw - 32);
  let style: React.CSSProperties;
  if (rect) {
    const below = vh - (rect.top + rect.height) > 230 || rect.top < 230;
    const left = Math.min(Math.max(16, rect.left + rect.width / 2 - width / 2), vw - width - 16);
    style = below ? { top: Math.min(rect.top + rect.height + 12, vh - 220), left, width } : { bottom: vh - rect.top + 12, left, width };
  } else {
    style = { top: "50%", left: "50%", width, transform: "translate(-50%, -50%)" };
  }

  return (
    <div className="fixed inset-0 z-[60]">
      {/* Blocks the page while the tour runs; the spotlight is a hole in a giant shadow. */}
      <div className="absolute inset-0" aria-hidden />
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-[6px] shadow-[0_0_0_9999px_rgb(34_48_42/0.55)] transition-all duration-300"
          style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        />
      ) : (
        <div aria-hidden className="absolute inset-0 bg-ink/55" />
      )}
      <div
        ref={popover}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        className="absolute overflow-hidden rounded-card bg-paper shadow-sheet"
        style={style}
      >
        {/* Focus stays on Next from step to step, so each new title, progress, and text is announced from here. */}
        <div aria-live="polite" aria-atomic="true">
          <div className="surface-walnut flex items-baseline justify-between gap-3 px-4 py-2">
            <h2 id="tour-title" className="font-display text-lg">
              {t(`tour.steps.${step.id}.title`)}
            </h2>
            <span className="text-xs opacity-85 tabular-nums">{t("tour.progress", { n: index + 1, total: steps.length })}</span>
          </div>
          <p id="tour-text" className="px-4 pt-3 text-sm text-ink">
            {step.text ?? t(`tour.steps.${step.id}.text`)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-4">
          {!last ? (
            <button type="button" onClick={() => onEnd(false)} className="text-sm font-semibold text-ink underline underline-offset-2">
              {t("tour.skip")}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            {index > 0 && (
              <button type="button" onClick={() => go(-1)} className={btnSecondarySm}>
                {t("tour.back")}
              </button>
            )}
            <button ref={nextButton} type="button" onClick={() => go(1)} className={btnPrimarySm}>
              {last ? t("tour.finish") : t("tour.next")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
