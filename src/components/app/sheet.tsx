"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n/client";

/**
 * A bottom sheet on phones, a centered panel on larger screens. Escape and the
 * backdrop close it; focus stays inside while it's open and returns after.
 * `bare` drops the header so the content brings its own (the record card's walnut band).
 * `labelledBy` names the dialog: one id, or several (a bare sheet named by its
 * content's title and its place); without it the header's title names it.
 * `locked` keeps it open while something in it finishes (a save): Escape and
 * the backdrop do nothing, and Close is disabled.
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
}) {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = labelledBy ?? "sheet-title";
  // What had focus when the sheet opened (read while it first renders, before anything inside can take focus): it gets focus back on close.
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  // The last element focused inside, for when React runs the effect below twice in development.
  const lastInside = useRef<HTMLElement | null>(null);
  // The parent re-renders often (a sync redraws the app on every page): the latest onClose is used, and the effect below runs once.
  const close = useEffectEvent(() => {
    if (!locked) onClose();
  });
  // Read when it closes: the latest one.
  const after = useRef(focusAfter);
  useLayoutEffect(() => {
    after.current = focusAfter;
  });

  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    // A field with autoFocus already has focus and keeps it; otherwise the panel takes it.
    const active = document.activeElement;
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
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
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
      const target = after.current?.() ?? (opener?.isConnected ? opener : null);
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
          <div className="flex items-start justify-between gap-3 border-b border-rule px-4 py-3">
            <h2 id={titleId} className="min-w-0 font-display text-xl text-ink">
              {title}
            </h2>
            {/* 44 px tall for a finger, reaching into the header's padding so the header keeps its height. */}
            <button
              type="button"
              disabled={locked}
              onClick={onClose}
              className="-my-2 -mr-1 min-h-11 shrink-0 rounded-pill px-3 py-1 text-sm font-semibold text-ink hover:bg-ink/5 disabled:opacity-50"
            >
              {t("common.close")}
            </button>
          </div>
        )}
        {/* Never sideways: content wider than the sheet is a bug, and this keeps it from panning the whole sheet. */}
        <div className={`overflow-x-hidden overflow-y-auto overscroll-contain ${bare ? "" : "px-4 py-4"}`}>{children}</div>
      </div>
    </div>
  );
}
