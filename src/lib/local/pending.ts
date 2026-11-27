/**
 * A collection asked for before signing up (a Discogs username, or "Start from
 * scratch"), kept in this browser until its import starts after sign-up. It
 * expires after 30 minutes, and it's dropped when the visitor picks something
 * else, so a sign-up closed without an account can't come back later as a
 * question about replacing the demo.
 */
const KEY = "ro:pending-import";

/** How long a pending import waits for the sign-up that starts it. */
export const PENDING_MAX_AGE_MS = 30 * 60 * 1000;

export type PendingImport = {
  username: string;
  /** When it was asked for (ms since the epoch). */
  at: number;
  /** The visitor already confirmed replacing the demo in this browser (the Collection panel asked). */
  confirmed: boolean;
};

/** An entry as stored; anything else (an older plain username, without a time) counts as expired. */
function parse(raw: string): PendingImport | null {
  try {
    const value = JSON.parse(raw) as Partial<PendingImport> | null;
    if (!value || typeof value.username !== "string" || !value.username || typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
    return { username: value.username, at: value.at, confirmed: value.confirmed === true };
  } catch {
    return null;
  }
}

export function setPendingImport(username: string, options: { confirmed?: boolean } = {}, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ username, at: now, confirmed: !!options.confirmed } satisfies PendingImport));
  } catch {
    // Storage can be unavailable (private mode); the user can type it again.
  }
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

/** The pending import, removed from storage (the import starts now, or the user was asked). */
export function takePendingImport(now = Date.now()): PendingImport | null {
  const value = peekPendingImport(now);
  clearPendingImport();
  return value;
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
 * sign-up it opened was closed without an account, so it's dropped. One asked
 * for on this same page is kept (its sign-up may still be open).
 */
export function dropPendingImportBefore(pageOpenedAt: number, now = Date.now()) {
  const value = peekPendingImport(now);
  if (value && value.at < pageOpenedAt) clearPendingImport();
}
