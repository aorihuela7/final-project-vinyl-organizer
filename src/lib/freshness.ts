/**
 * The six-hour rule of the Discogs terms: Discogs data more than six hours
 * old isn't shown. Checked when the app opens, and again while a tab stays
 * open (on focus, when it comes back into view, and every few minutes).
 */
import { FRESHNESS_MS } from "@/lib/config";

/** How often an open tab checks the rule again. */
export const FRESHNESS_CHECK_MS = 5 * 60 * 1000;

/** True when data fetched from Discogs at `iso` is more than six hours old, or when it's unknown. */
export function isStale(iso: string | null | undefined, now = Date.now()): boolean {
  if (!iso) return true;
  const at = new Date(iso).getTime();
  return !Number.isFinite(at) || now - at > FRESHNESS_MS;
}

/**
 * How old a release fetched from Discogs may be to be stored as a record
 * ("Add a new record"). The server keeps releases up to six hours for the
 * record card, which is fine to show, but a record stored from such a copy
 * would be older than its sync time says, and the rule would slip.
 */
export const STORE_MAX_AGE_MS = 10 * 60 * 1000;

/** True when data fetched from Discogs at `iso` is recent enough to store now. */
export function freshEnoughToStore(iso: string | null | undefined, now = Date.now()): boolean {
  if (!iso) return false;
  const at = new Date(iso).getTime();
  // A time far in the future (a wrong clock) doesn't count as fresh.
  return Number.isFinite(at) && now - at <= STORE_MAX_AGE_MS && at - now <= 60_000;
}
