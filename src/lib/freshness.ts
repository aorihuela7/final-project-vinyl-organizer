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
