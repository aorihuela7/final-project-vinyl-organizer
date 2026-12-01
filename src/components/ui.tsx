/**
 * Shared Nogal building blocks: pill buttons, pill inputs, paper cards, and
 * banners. Class strings rather than wrappers where a wrapper would only get
 * in the way (Clerk buttons, links, form controls).
 */
import type { MouseEvent, ReactNode } from "react";

/**
 * Pills keep their label on one line, as in the Nogal mockup: rows of buttons
 * wrap instead. A label that can be wider than a small phone's screen on its
 * own adds max-sm:whitespace-normal where it's used; a label in the user's own
 * words uses btnSecondarySmWrap.
 */

/**
 * On phones a small control's tap area is at least 44 × 44 px, however small
 * it looks: an invisible layer, centered on it, that reaches past its edges
 * (the look and the layout don't change). For buttons, links, and other
 * elements that can hold a ::after.
 */
export const hitArea =
  "relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-11 max-sm:after:w-full max-sm:after:min-w-11 max-sm:after:-translate-x-1/2 max-sm:after:-translate-y-1/2";

/** Primary: an ink pill with paper text. */
export const btnPrimary =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-pill bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/** Secondary: an outlined ink pill on a transparent background. */
export const btnSecondary =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-pill border border-ink bg-transparent px-5 py-2.5 text-[15px] text-ink hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/** Small variants for dense places (sheets, lists): about 32 px tall, with a 44 px tap area on phones (hitArea). */
export const btnPrimarySm = `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-pill bg-ink px-4 py-1.5 text-sm font-semibold text-paper hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${hitArea}`;
const secondarySm = `inline-flex items-center justify-center gap-1.5 rounded-pill border border-ink bg-transparent px-4 py-1.5 text-sm text-ink hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${hitArea}`;
export const btnSecondarySm = `${secondarySm} whitespace-nowrap`;
/** The same pill for a label in the user's own words (a place's name, up to 60 characters): it wraps instead of widening its card. */
export const btnSecondarySmWrap = `${secondarySm} max-w-full [overflow-wrap:anywhere]`;

/** Destructive actions (replace a collection): an outlined danger pill, never the ink primary. */
export const btnDangerSm = `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-pill border border-danger bg-transparent px-4 py-1.5 text-sm font-semibold text-danger hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${hitArea}`;

/**
 * Close in a dialog's walnut band (every sheet, the record card, the
 * compartment view): an outlined pill in the band's light color, 44 px tall
 * for a finger.
 */
export const btnCloseOnWalnut =
  "min-h-11 shrink-0 rounded-pill border border-on-walnut/60 px-3 py-1 text-sm font-semibold text-on-walnut hover:bg-on-walnut/10 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/**
 * A button that waits for what it started (a save, a run) keeps keyboard focus: it's marked aria-disabled while it
 * waits, looking like a disabled button (the classes above), and presses do nothing meanwhile. A disabled button
 * would drop focus to the page, where keyboard and screen reader users lose their place.
 */
export function waitingButton(waiting: boolean, onPress: (e: MouseEvent<HTMLButtonElement>) => void) {
  return {
    "aria-disabled": waiting || undefined,
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (!waiting) onPress(e);
    },
  };
}

/** A quiet text button (Undo, ✕): small on screen, a 44 px tap area on phones. */
export const btnText = `rounded-pill px-2 py-1 text-sm font-semibold text-ink underline-offset-2 hover:underline disabled:opacity-50 aria-disabled:opacity-50 ${hitArea}`;

/**
 * Text and number fields: paper pills with a 1 px line. 16 px text, so a
 * phone doesn't zoom in when one gets focus.
 */
export const input =
  "min-w-0 rounded-pill border border-input-line bg-paper px-4 py-2 text-base text-ink placeholder:text-muted disabled:opacity-50";

/**
 * Every select: the language selector's paper pill with an ink chevron, not
 * the browser's own. It never grows wider than what holds it, so a long
 * option ("Al 98% después de comprar", "Estante de nichos 4×4") is cut
 * instead of widening a card or the page. selectBase leaves the size to the
 * caller: the header's selector is smaller than a form's (select).
 */
export const selectBase =
  "select-chevron min-w-0 max-w-full cursor-pointer appearance-none truncate rounded-[18px] border border-input-line bg-paper pr-[30px] pl-3.5 text-ink disabled:cursor-not-allowed disabled:opacity-50";
export const select = `${selectBase} py-2 text-base`;

/** A paper card. */
export const card = "rounded-card bg-paper shadow-card";

/** A paper strip with a 4 px mustard rule on the left. Links inside are underlined ink. */
export function Banner({
  children,
  tone = "info",
  role = "status",
  className = "",
}: {
  children: ReactNode;
  tone?: "info" | "warning" | "danger";
  role?: "status" | "alert";
  className?: string;
}) {
  const rule = tone === "danger" ? "border-l-danger" : "border-l-mustard";
  return (
    <div
      role={role}
      aria-live={role === "status" ? "polite" : undefined}
      className={`rounded-card border-l-4 ${rule} bg-paper px-3 py-2 text-sm text-ink shadow-card [&_a]:underline [&_a]:underline-offset-2 ${className}`}
    >
      {children}
    </div>
  );
}

/** The walnut band at the top of a sheet; the record card and the compartment view draw the same band in their own header. */
export function WalnutBand({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`surface-walnut px-[18px] py-3 ${className}`}>{children}</div>;
}
