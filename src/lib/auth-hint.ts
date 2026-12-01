/**
 * Whether this browser is known to be signed out before Clerk has loaded, so
 * the demo (which lives only in the browser) doesn't have to wait for a
 * third-party script and two round trips, or hang when Clerk can't load.
 * Clerk keeps a __client_uat cookie on the app's domain (sometimes with a
 * suffix per instance): "0" means signed out, and without one nobody has
 * signed in here. Any other value might be a session: then wait for Clerk.
 */
export function knownSignedOut(cookie: string): boolean {
  return cookie
    .split(";")
    .map((part) => part.trim())
    .filter((part) => /^__client_uat(_[\w-]+)?=/.test(part))
    .every((part) => {
      const value = part.slice(part.indexOf("=") + 1);
      return value === "" || value === "0";
    });
}

/** How long the app waits for Clerk before running the demo without it. */
export const CLERK_WAIT_MS = 8000;
