/**
 * Moving a shelf up or down in the flow order with its arrows: the arrow
 * pressed is disabled once the shelf reaches that end of the list, so keyboard
 * focus goes to the other arrow, which can move it back.
 */

/** Which arrow keeps focus after a shelf moved by `delta` (-1 up, +1 down) to `index` of `count`: the other one at an end, or none (the arrow pressed can still move it). */
export function arrowAfterMove(index: number, count: number, delta: -1 | 1): "up" | "down" | null {
  if (count < 2) return null;
  if (delta < 0 && index === 0) return "down";
  if (delta > 0 && index === count - 1) return "up";
  return null;
}
