/**
 * The codes the server answers with when something fails. Routes send
 * { code, retryAfterMs? } and import jobs store a code in last_error; the
 * browser turns them into words (src/lib/errors.ts). No imports, so routes
 * don't carry the dictionaries.
 */

/** Why an import job stopped, as stored in import_jobs.last_error. */
export type ImportErrorCode = "user_not_found" | "private" | "discogs_busy" | "discogs_down" | "discogs_error" | "invalid" | "too_big" | "replaced";

/** What an API route answers when something fails (the HTTP status says the rest). */
export type ApiErrorCode =
  | "signed_out"
  | "too_many"
  | "invalid"
  | "not_found"
  | "release_not_found"
  | "discogs_busy"
  | "discogs_down"
  | "cross_site"
  | "json_only"
  /** A sync asked for a collection the account no longer has (replaced in another tab or on another device). */
  | "collection_changed"
  | "server";

/** A Discogs error status as an import error code (the username is on the job). */
export function discogsErrorCode(status: number): ImportErrorCode {
  if (status === 404) return "user_not_found";
  if (status === 401 || status === 403) return "private";
  if (status === 429) return "discogs_busy";
  if (status >= 500) return "discogs_down";
  return "discogs_error";
}
