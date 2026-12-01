/**
 * Errors as people see them: always a translated message, never the text of a
 * server, the database, Discogs, or the browser (that text goes to the console).
 * The app's API routes answer a failure with a code ({ code, retryAfterMs? }),
 * and the browser picks the words.
 */
import { msg, type Msg } from "@/i18n/core";
import { APP_NAME } from "./config";

export { discogsErrorCode, type ApiErrorCode, type ImportErrorCode } from "./error-codes";

/** A failed answer from one of the app's API routes. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly retryAfterMs: number | null,
  ) {
    super(`Request failed (${status}${code ? `, ${code}` : ""}).`);
    this.name = "ApiError";
  }
}

/** Reads a failed response: the code and wait from its JSON body, or the Retry-After header. */
export async function apiError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { code?: unknown; retryAfterMs?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code : null;
  let retryAfterMs = typeof body?.retryAfterMs === "number" && Number.isFinite(body.retryAfterMs) ? body.retryAfterMs : null;
  const header = Number(res.headers.get("retry-after"));
  if (retryAfterMs === null && res.headers.has("retry-after") && Number.isFinite(header)) retryAfterMs = header * 1000;
  return new ApiError(res.status, code, retryAfterMs);
}

/**
 * The request never got an answer: the browser is offline or the connection
 * dropped. fetch says so with a TypeError whose text depends on the browser
 * (supabase-js passes it on as "TypeError: Failed to fetch").
 */
export function isOffline(err: unknown): boolean {
  if (err instanceof ApiError) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const text = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : "";
  return /failed to fetch|networkerror|load failed|network connection was lost|fetch failed/i.test(text);
}

/** Worth trying again by itself: no connection, or the server (or Discogs behind it) had a moment. */
export function isTransient(err: unknown): boolean {
  return isOffline(err) || (err instanceof ApiError && err.status >= 500);
}

/** The Discogs side of a code, when there's one. */
function discogsMsg(code: string | null | undefined): Msg | null {
  if (code === "discogs_busy") return msg("errors.discogsBusy");
  if (code === "discogs_down") return msg("notices.discogsDown");
  return null;
}

/** Why an import of `username` stopped, from its job's code; null for anything else (older free text, unknown codes). */
export function importFailure(code: string | null | undefined, username: string): Msg | null {
  if (code === "user_not_found") return msg("errors.userNotFound", { username });
  if (code === "private") return msg("errors.private", { username });
  if (code === "invalid") return msg("errors.invalidImport");
  if (code === "too_big") return msg("errors.tooBig", { app: APP_NAME });
  // Retired by another import of another collection, started in another tab or on another device.
  if (code === "replaced") return msg("errors.importReplaced");
  return discogsMsg(code);
}

/**
 * Why replacing the collection with `username`'s failed, naming that user once: the reason alone when it
 * already says who ("We couldn't find the Discogs user “x”"), "Couldn't import “x”:" before any other.
 * Either way it ends saying the current collection didn't change.
 */
export function replacementFailure(username: string, reason: Msg): Msg {
  return reason.vars && "username" in reason.vars ? msg("notices.replaceFailedNamed", { message: reason }) : msg("notices.replaceFailed", { username, message: reason });
}

/**
 * What to tell the person: no connection (`offline`), a reason from the
 * route's code, or `fallback` for anything else. Never the error's own text.
 */
export function errorReason(err: unknown, fallback: Msg, offline: Msg = msg("errors.offline")): Msg {
  if (isOffline(err)) return offline;
  if (!(err instanceof ApiError)) return fallback;
  if (err.code === "signed_out") return msg("errors.signedOut");
  if (err.code === "too_many") return msg("errors.tooMany");
  if (err.code === "release_not_found") return msg("errors.releaseNotFound");
  if (err.code === "collection_changed") return msg("errors.collectionChanged");
  return discogsMsg(err.code) ?? (err.status === 502 || err.status === 503 || err.status === 504 ? msg("notices.discogsDown") : fallback);
}

/** How long to wait before trying again: the server's hint, kept between `min` and `max`. */
export function retryDelay(err: unknown, fallbackMs: number, min = 1000, max = 30_000): number {
  const hint = err instanceof ApiError && err.retryAfterMs !== null ? err.retryAfterMs : fallbackMs;
  return Math.min(max, Math.max(min, hint));
}
