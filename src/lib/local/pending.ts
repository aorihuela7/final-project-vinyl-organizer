/**
 * A collection asked for before signing up (a Discogs username, or "Start from
 * scratch"), kept in this browser for the sign-up it opened. That sign-up comes
 * back to the app with the entry's nonce in the address (/app?pending=…), and
 * only that starts the import: a sign-up closed without an account, or any
 * other sign-in in this browser (the header's, someone else's on a shared
 * computer), never does. It also expires after 30 minutes, and it's dropped
 * when the visitor picks something else.
 */
const KEY = "ro:pending-import";

/** The address parameter that brings a sign-up's nonce back to the app. */
export const PENDING_PARAM = "pending";

/** How long a pending import waits for the sign-up that starts it. */
export const PENDING_MAX_AGE_MS = 30 * 60 * 1000;

export type PendingImport = {
  username: string;
  /** When it was asked for (ms since the epoch). */
  at: number;
  /** The visitor already confirmed replacing the demo in this browser (the Collection panel asked). */
  confirmed: boolean;
  /** Ties it to the sign-up it opened: that sign-up's redirect carries it back. */
  nonce: string;
};

/** An entry as stored; anything else (an older one without a time or a nonce) counts as expired. */
function parse(raw: string): PendingImport | null {
  try {
    const value = JSON.parse(raw) as Partial<PendingImport> | null;
    if (!value || typeof value.username !== "string" || !value.username || typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
    if (typeof value.nonce !== "string" || !value.nonce) return null;
    return { username: value.username, at: value.at, confirmed: value.confirmed === true, nonce: value.nonce };
  } catch {
    return null;
  }
}

/** A new nonce: random, so no other sign-up's redirect carries it. */
function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Keeps the choice for the sign-up about to open. Returns the nonce its redirect has to bring back (see pendingImportUrl). */
export function setPendingImport(username: string, options: { confirmed?: boolean } = {}, now = Date.now(), nonce = newNonce()): string {
  try {
    localStorage.setItem(KEY, JSON.stringify({ username, at: now, confirmed: !!options.confirmed, nonce } satisfies PendingImport));
  } catch {
    // Storage can be unavailable (private mode); the user can type it again.
  }
  return nonce;
}

/** Where a sign-up returns to (or a signed-in visitor goes) to start the import kept with `nonce`. */
export function pendingImportUrl(nonce: string): string {
  return `/app?${PENDING_PARAM}=${encodeURIComponent(nonce)}`;
}

/** The pending import, if it's still fresh (an expired one is removed). */
export function peekPendingImport(now = Date.now()): PendingImport | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value = parse(raw);
    // Expired, unreadable, or from a clock far in the future: forget it.
    if (!value || now - value.at > PENDING_MAX_AGE_MS || value.at - now > 60_000) {
      localStorage.removeItem(KEY);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

/**
 * The pending import for the sign-up that came back with `nonce` (the
 * address's ?pending), or null. It's removed from storage either way: the
 * account that just signed in either starts it now or never had asked for it.
 */
export function claimPendingImport(nonce: string | null, now = Date.now()): PendingImport | null {
  const value = peekPendingImport(now);
  clearPendingImport();
  return value && nonce && value.nonce === nonce ? value : null;
}

/** The visitor picked something else (the demo, "Sign up to save"): nothing waits anymore. */
export function clearPendingImport() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to do
  }
}

/**
 * Signed out on a page opened after the pending import was asked for: the
 * sign-up it opened was closed without an account, so it's dropped (the
 * first screen doesn't offer its username again). One asked for on this same
 * page is kept: its sign-up may still be open.
 */
export function dropPendingImportBefore(pageOpenedAt: number, now = Date.now()) {
  const value = peekPendingImport(now);
  if (value && value.at < pageOpenedAt) clearPendingImport();
}
