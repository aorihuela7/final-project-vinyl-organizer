"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { WalnutBand, btnCloseOnWalnut } from "../ui";
import { sheetTab, type SheetSpot } from "./sheet-tab";
import { passFocus } from "./pass-focus";

/**
 * A bottom sheet on phones, a centered panel on larger screens. Escape and the
 * backdrop close it; focus stays inside while it's open and returns after.
 * Its header is a walnut band with the title and an outlined Close pill, the
 * same as the record card's and the compartment view's, so every dialog looks
 * alike. `bare` drops it so the content brings its own (those two bands).
 * `labelledBy` names the dialog: one id, or several (a bare sheet named by its
 * content's title and its place); without it the header's title names it.
 * `locked` keeps it open while something in it finishes (a save): Escape and
 * the backdrop do nothing, Close is disabled, and focus stays in the sheet.
 */
export function Sheet({
  title,
  onClose,
  children,
  labelledBy,
  wide = false,
  bare = false,
  locked = false,
  focusAfter,
  focusFallback,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  labelledBy?: string;
  /** Wider on larger screens (the compartment view). */
  wide?: boolean;
  bare?: boolean;
  locked?: boolean;
  /** Where focus goes once it closes, instead of back to what had focus when it opened (null: there, as usual). */
  focusAfter?: () => HTMLElement | null;
  /** Where focus goes once it closes when nothing had focus before it, or that's gone too (a sheet that opened by itself). */
  focusFallback?: () => HTMLElement | null;
}) {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = labelledBy ?? "sheet-title";
  // What had focus when the sheet opened (read while it first renders, before anything inside can take focus): it gets focus back on close.
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  // What has focus outside once it's open: the opener may have left with whatever opened this sheet (a sheet that
  // closed as this one opened, a row that went away), and then focus is where that one gave it back.
  const settled = useRef<HTMLElement | null>(null);
  // The last element focused inside, for when React runs the effect below twice in development.
  const lastInside = useRef<HTMLElement | null>(null);
  // The parent re-renders often (a sync redraws the app on every page): the latest onClose is used, and the effect below runs once.
  const close = useEffectEvent(() => {
    if (!locked) onClose();
  });
  // Read when it closes: the latest ones.
  const after = useRef(focusAfter);
  const fallback = useRef(focusFallback);
  useLayoutEffect(() => {
    after.current = focusAfter;
    fallback.current = focusFallback;
  });

  // Locked, its buttons wait (disabled): focus on one of them would fall out of the sheet, so the panel takes it.
  useEffect(() => {
    if (locked) passFocus(null, () => panel.current);
  }, [locked]);

  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    // A field with autoFocus already has focus and keeps it; otherwise the panel takes it.
    const active = document.activeElement;
    if (!settled.current && active instanceof HTMLElement && active !== document.body && !el.contains(active)) settled.current = active;
    if (active instanceof HTMLElement && el.contains(active)) lastInside.current = active;
    else (lastInside.current && el.contains(lastInside.current) ? lastInside.current : el).focus({ preventScroll: true });
    const onFocusIn = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && el.contains(e.target)) lastInside.current = e.target;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key !== "Tab") return;
      // Keep focus inside the dialog.
      const focusable = Array.from(
        el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])'),
      );
      // Nothing to reach (every button waits for a save): focus stays on the sheet.
      if (focusable.length === 0) {
        e.preventDefault();
        el.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const spotOf = (now: Element | null): SheetSpot => {
        // What had focus went away (a button that left with the card it was in).
        if (!(now instanceof HTMLElement) || !el.contains(now)) return "outside";
        if (now === el) return "panel";
        if (now === first && now === last) return "only";
        if (now === first) return "first";
        if (now === last) return "last";
        if (focusable.includes(now)) return "between";
        // Something only the app focuses (the card's heading, a message): where it sits says where Tab goes from it.
        if (first.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_PRECEDING) return "before";
        if (last.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING) return "after";
        return "between";
      };
      const to = sheetTab(spotOf(document.activeElement), e.shiftKey);
      if (!to) return;
      e.preventDefault();
      (to === "first" ? first : last).focus();
    };
    document.addEventListener("keydown", onKey);
    el.addEventListener("focusin", onFocusIn);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      el.removeEventListener("focusin", onFocusIn);
      document.body.style.overflow = overflow;
      // Back where the user was, or where the caller says, without scrolling the page to it (it may be far up the map).
      const there = (x: Element | null | undefined) => (x instanceof HTMLElement && x !== document.body && x.isConnected ? x : null);
      const target = after.current?.() ?? there(opener) ?? there(settled.current) ?? fallback.current?.() ?? null;
      target?.focus({ preventScroll: true });
    };
  }, [opener]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <button type="button" aria-label={t("common.close")} className="absolute inset-0 bg-ink/45" onClick={locked ? undefined : onClose} tabIndex={-1} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-sheet
        className={`relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[10px] bg-paper shadow-sheet outline-none sm:rounded-card ${wide ? "sm:max-w-3xl" : ""}`}
      >
        {!bare && (
          <WalnutBand className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="min-w-0 font-display text-lg leading-tight">
              {title}
            </h2>
            <button type="button" disabled={locked} onClick={onClose} className={btnCloseOnWalnut}>
              {t("common.close")}
            </button>
          </WalnutBand>
        )}
        {/* Never sideways: content wider than the sheet is a bug, and this keeps it from panning the whole sheet. */}
        <div className={`overflow-x-hidden overflow-y-auto overscroll-contain ${bare ? "" : "px-[18px] py-4"}`}>{children}</div>
      </div>
    </div>
  );
}
