"use client";

import { useEffect, useState } from "react";
import { useAuth, useClerk } from "@clerk/nextjs";
import { CLERK_WAIT_MS } from "@/lib/auth-hint";

/**
 * Clerk didn't load (blocked by a filter, an outage): true once it says so,
 * or after a few seconds without it, until it loads after all. Signing up and
 * signing in can't work meanwhile, so what needs them says why it waits.
 */
export function useClerkFailed(): boolean {
  const { isLoaded } = useAuth();
  const clerk = useClerk();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (isLoaded) return;
    const timer = setTimeout(() => setFailed(true), CLERK_WAIT_MS);
    const onStatus = (status: string) => {
      if (status === "error") setFailed(true);
    };
    clerk.on?.("status", onStatus, { notify: true });
    return () => {
      clearTimeout(timer);
      clerk.off?.("status", onStatus);
    };
  }, [isLoaded, clerk]);
  return !isLoaded && failed;
}
