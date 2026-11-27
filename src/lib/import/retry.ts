/**
 * What the browser does when asking for the next page of an import fails. The
 * job lives in the database, so a dropped connection or a server hiccup loses
 * nothing: the browser waits and asks again (2, 4, 8, 16, then 32 s; at once
 * when it comes back online), and only then stops, saying the import goes on later.
 */
import { ApiError, isTransient, retryDelay } from "@/lib/errors";

/** The waits between tries after a dropped connection or a server error; then the browser stops. */
export const STEP_RETRY_DELAYS_MS = [2000, 4000, 8000, 16_000, 32_000] as const;

/** How many times a 401 refreshes the session and tries again before the import stops. */
export const SESSION_RETRIES = 2;

export type StepFailure =
  /** Asked too fast (429): wait as the server says, then ask again. Not a connection problem. */
  | { action: "wait"; ms: number }
  /** The connection dropped or the server had a moment: wait (less if the browser comes back online), then try again. */
  | { action: "retry"; ms: number }
  /** The browser says it's offline: wait for the connection; this doesn't use up a try. */
  | { action: "offline" }
  /**
   * Signed out for the server (401) while the browser is signed in: the session
   * cookie was a moment late (right after signing up) or expired in a
   * background tab. Refresh the session token and try again, twice at most.
   */
  | { action: "refresh" }
  /** Every try failed: stop. The job is saved and goes on later. */
  | { action: "lost" }
  /** Anything else (signed out, a bad request): the import can't go on from here. */
  | { action: "fail" };

/** What to do after a failed step, given how many tries in a row have failed so far and whether the browser is online. */
export function onStepFailure(err: unknown, failures: number, online: boolean): StepFailure {
  if (err instanceof ApiError && err.status === 429) return { action: "wait", ms: retryDelay(err, 3000, 1000, 60_000) };
  if (err instanceof ApiError && err.status === 401) return failures < SESSION_RETRIES ? { action: "refresh" } : { action: "fail" };
  if (!isTransient(err)) return { action: "fail" };
  if (!online) return { action: "offline" };
  const ms = STEP_RETRY_DELAYS_MS[failures];
  return ms === undefined ? { action: "lost" } : { action: "retry", ms };
}

/** An import that couldn't reach the server after every try. It's saved in the database and resumes later. */
export class ConnectionLost<Job> extends Error {
  constructor(
    readonly job: Job,
    readonly reason: unknown,
  ) {
    super("The connection dropped during an import.");
    this.name = "ConnectionLost";
  }
}
