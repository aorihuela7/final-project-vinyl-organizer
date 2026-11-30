"use client";

import { useEffect, useEffectEvent } from "react";

/**
 * Calls `onPassed` once `until` (a time by this device's clock, in ms) has
 * passed: Discogs data leaves the screen six hours after Discogs sent it. A
 * timer only counts the time the device is awake (after a laptop sleeps it
 * fires hours late), so the clock is also checked when the page comes back
 * into view or gets focus, and every minute. Null: nothing to watch.
 */
export function useDeadline(until: number | null, onPassed: () => void) {
  const passed = useEffectEvent(onPassed);
  useEffect(() => {
    if (until === null) return;
    const check = () => {
      if (Date.now() >= until) passed();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    const timer = setTimeout(check, Math.max(0, until - Date.now()));
    const minute = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      clearInterval(minute);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [until]);
}
