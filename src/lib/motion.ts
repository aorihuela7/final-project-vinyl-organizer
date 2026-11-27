/**
 * Motion that respects the system setting to reduce it. The rule in
 * globals.css stops CSS transitions and animations, but it can't reach a
 * scroll that asks for "smooth" from JavaScript: every scroll that would
 * animate asks here instead.
 */

/** Whether the user asked the system for less motion (never on the server). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** How to scroll: a jump ("auto") when the user asked for less motion, otherwise "smooth". */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth";
}
