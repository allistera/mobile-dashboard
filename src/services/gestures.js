/* Pure gesture/stepping helpers for the fullscreen camera viewer (and any
   future swipeable surface) — extracted so the thresholds are unit-testable. */

/* Classify a pointer drag: returns +1 (swipe left → step forward), -1 (swipe
   right → step back), or 0 when the drag is too short or too vertical to be
   a deliberate horizontal swipe (a tap, a scroll). */
export function swipeDirection(dx, dy, minPx = 60) {
  if (Math.abs(dx) < minPx || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

/* Step an index by direction, wrapping at both ends. */
export function stepIndex(index, direction, length) {
  return (index + direction + length) % length;
}
