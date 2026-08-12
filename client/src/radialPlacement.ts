/**
 * Placement rules for the radial controls, kept pure so they can be tested without a
 * DOM — the same split as `captionAbove` in RadialCaption.
 */

/**
 * Pull a ring's centre far enough inside the viewport that the whole ring stays
 * reachable. Returns the centre unchanged when the ring already fits.
 *
 * The radial menu and the attack dial both open at the screen position of the body they
 * act on, which near an edge puts buttons and a chunk of the dial's arc off-screen where
 * no finger can reach them. Moving the centre costs the visual link to the body; leaving
 * it costs the control. On a phone that is not a close call.
 *
 * A ring wider than the viewport cannot fit on either axis. Centring it is the least bad
 * answer — clamping both edges in turn would just land on whichever was applied last.
 */
export function clampRingCenter(
  x: number,
  y: number,
  ringEdge: number,
  viewportW: number,
  viewportH: number,
): { x: number; y: number } {
  return { x: clampAxis(x, ringEdge, viewportW), y: clampAxis(y, ringEdge, viewportH) };
}

function clampAxis(v: number, edge: number, extent: number): number {
  if (!Number.isFinite(extent)) return v;
  if (2 * edge >= extent) return extent / 2;
  return Math.min(extent - edge, Math.max(edge, v));
}
