/**
 * Tracklists seen during this visit, kept in the browser's memory (never in
 * the database, never on disk) so going back to a record doesn't ask again:
 * walking along the shelf with the arrow keys or "Just to the right" used to
 * spend the per-visitor limit in under a minute. Discogs data is never shown
 * more than six hours after Discogs sent it, so each entry is dropped six
 * hours after the server fetched it (the route says when).
 */
import type { TracklistSection } from "./tracklist";

/** The Discogs terms: data no more than six hours old. */
export const TRACKLIST_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** How many releases to remember: the oldest goes first. */
const MAX_ENTRIES = 300;

export type CachedTracklist = { sections: TracklistSection[]; expiresAt: number };

const entries = new Map<number, CachedTracklist>();

/**
 * When a tracklist Discogs sent at `fetchedAt` (by the server's clock) must
 * go, by this browser's clock. The response's Date header gives the server's
 * clock, so a device whose clock is off still keeps it no longer than six
 * hours; without it, `fetchedAt` is read as is. Null when there's no valid
 * `fetchedAt`: its age is unknown, so it's shown for six hours at most (the
 * server's cache keeps nothing past six hours) but never kept.
 */
export function tracklistExpiry(fetchedAt: unknown, serverDate: string | null, now: number): number | null {
  const fetched = typeof fetchedAt === "string" ? Date.parse(fetchedAt) : NaN;
  if (!Number.isFinite(fetched)) return null;
  const serverNow = serverDate ? Date.parse(serverDate) : NaN;
  // How old it already is, never negative (the Date header only has whole seconds).
  const age = Math.max(0, (Number.isFinite(serverNow) ? serverNow : now) - fetched);
  return now + Math.max(0, TRACKLIST_MAX_AGE_MS - age);
}

/**
 * Until when a tracklist just received may stay on screen: until it must go
 * (`until`, from tracklistExpiry), or six hours from now when its age is
 * unknown. Null when it's already too old to show: it isn't shown at all.
 */
export function tracklistShownUntil(until: number | null, now: number): number | null {
  if (until === null) return now + TRACKLIST_MAX_AGE_MS;
  return until > now ? until : null;
}

/** The tracklist of `releaseId` if it's still fresh enough to show, else nothing (and it's forgotten). */
export function readTracklist(releaseId: number, now = Date.now()): CachedTracklist | null {
  const entry = entries.get(releaseId);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    entries.delete(releaseId);
    return null;
  }
  return entry;
}

/** Keeps a tracklist until `expiresAt` (nothing is kept past it, or with no time left). */
export function rememberTracklist(releaseId: number, sections: TracklistSection[], expiresAt: number, now = Date.now()): void {
  if (expiresAt <= now) return;
  entries.delete(releaseId);
  entries.set(releaseId, { sections, expiresAt });
  // Oldest first: past the cap, forget the one kept longest ago.
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
}

/** For tests. */
export function forgetTracklists(): void {
  entries.clear();
}
