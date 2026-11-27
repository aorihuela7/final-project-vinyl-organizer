/**
 * One-time hints: once dismissed or acted on, this browser remembers it and
 * the hint doesn't come back. Without storage (private mode) a hint stays
 * dismissed until the page reloads.
 */
const PREFIX = "ro:hint:";
const EVENT = "ro:hints";
const dismissed = new Set<string>();

export function hintDone(name: string): boolean {
  if (dismissed.has(name)) return true;
  try {
    return localStorage.getItem(PREFIX + name) === "done";
  } catch {
    return false;
  }
}

export function markHintDone(name: string) {
  dismissed.add(name);
  try {
    localStorage.setItem(PREFIX + name, "done");
  } catch {
    // Remembered for this page only.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Calls `onChange` when a hint is dismissed here or in another tab. */
export function subscribeHints(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
