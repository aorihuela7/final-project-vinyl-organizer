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

/** How long an open tab waits after a background update failed before trying again by itself. */
export const AUTO_RETRY_MIN_MS = 60 * 1000;
/** The longest wait: however often an update fails, the tab tries again at least this often. */
export const AUTO_RETRY_MAX_MS = 30 * 60 * 1000;

/**
 * The wait after `failures` failed background updates in a row: 1, 2, 4, 8,
 * 16, then 30 minutes. Never more often than once a minute, so a busy Discogs
 * or a server having a bad moment isn't asked again and again; never longer
 * than half an hour, so the tab is never stuck on data over six hours old.
 */
export function autoRetryDelay(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(AUTO_RETRY_MAX_MS, AUTO_RETRY_MIN_MS * 2 ** (failures - 1));
}

/**
 * When an open tab may update from Discogs again by itself (the owner's sync,
 * the browser demo's refresh) after failed updates. What someone asks for
 * (Update now, Try again, coming back online) doesn't wait.
 */
export type AutoRetry = {
  /** An update failed (or ended with data still over six hours old): the next one waits longer. */
  failed(now?: number): void;
  /** An update went through: the next one is due whenever the data gets old. */
  reset(): void;
  /** The wait after the last failure is over. */
  due(now?: number): boolean;
  readonly failures: number;
};

export function createAutoRetry(): AutoRetry {
  let failures = 0;
  let next = 0;
  return {
    failed(now = Date.now()) {
      failures++;
      next = now + autoRetryDelay(failures);
    },
    reset() {
      failures = 0;
      next = 0;
    },
    due(now = Date.now()) {
      return now >= next;
    },
    get failures() {
      return failures;
    },
  };
}

/**
 * When a copy of Discogs data fetched at different moments counts as fetched:
 * the oldest of them (the browser demo, and records added by hand that
 * couldn't be refreshed with it). A missing or unreadable time counts as `unknown`.
 */
export function oldestFetch(times: ReadonlyArray<string | null | undefined>, unknown: string): string {
  const fallback = Date.parse(unknown);
  let oldest = Infinity;
  for (const t of times) {
    const at = t ? Date.parse(t) : NaN;
    oldest = Math.min(oldest, Number.isFinite(at) ? at : fallback);
  }
  return Number.isFinite(oldest) ? new Date(oldest).toISOString() : unknown;
}

/**
 * Records added by hand refreshed less than this long ago are left for the
 * next update: an update tried again soon after one that left a record
 * behind (or "Update now" right after a sync) doesn't fetch them all again.
 */
export const REFRESH_AFTER_MS = 60 * 60 * 1000;
