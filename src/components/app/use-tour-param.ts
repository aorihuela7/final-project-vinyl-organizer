"use client";

import { useEffect, useRef } from "react";

/** Drops ?tour=1 from the address once the tour it asked for has started (like ?start=demo). */
function dropTourParam() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("tour")) return;
  url.searchParams.delete("tour");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/**
 * /app?tour=1 (Help pressed on another page) starts the tour once the app is
 * ready, half a second later, and the address forgets it, so a reload doesn't
 * start it again. Once per request, not again each time the map changes; and
 * once it's gone from the address, the next ?tour=1 is a new request (Next may
 * show this same page again, which keeps its state).
 */
export function useTourParam(wantsTour: boolean, ready: boolean, start: () => void) {
  const handled = useRef(false);
  useEffect(() => {
    if (!wantsTour) handled.current = false;
  }, [wantsTour]);
  useEffect(() => {
    if (!wantsTour || !ready || handled.current) return;
    const timer = setTimeout(() => {
      handled.current = true;
      start();
      dropTourParam();
    }, 500);
    return () => clearTimeout(timer);
  }, [wantsTour, ready, start]);
}
