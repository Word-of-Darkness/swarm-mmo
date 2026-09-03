/**
 * The top bar's edge fade: which side (or both, or neither) currently has more content
 * than is visible, and the CSS mask that draws accordingly.
 *
 * Split out from TopBar.tsx rather than kept inline, the way RadialCaption.tsx keeps its
 * placement rules: TopBar exports a component, and CSS has no selector for "this element
 * is scrolled" to lean on instead (`:has()` cannot express scroll offset; scroll-driven
 * animations only reached Safari in version 26, which is the browser this affordance
 * matters most on) — so a small scroll listener computes it, and these are its rules,
 * kept testable without a DOM.
 */

/** Ramp width of the fade, in CSS pixels. About half a button: enough to read as a
 *  fade, not enough to hide a badge riding on the button just inside it. */
export const FADE_PX = 24;

/**
 * Which edges currently hide more content, from a `scroll` event's own numbers.
 *
 * The 1px slack matters: fractional layout leaves `scrollLeft` a hair short of its
 * maximum at rest, and without it the right fade would never clear.
 */
export function edgeFadeState(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
): { left: boolean; right: boolean } {
  return {
    left: scrollLeft > 1,
    right: scrollLeft < scrollWidth - clientWidth - 1,
  };
}

/**
 * The `mask-image` value for the given edges, or `undefined` when neither is faded — so
 * the row costs nothing to paint when everything already fits.
 */
export function edgeFadeMask(left: boolean, right: boolean): string | undefined {
  if (!left && !right) return undefined;
  const stops: string[] = [];
  stops.push(left ? "transparent 0" : "black 0");
  if (left) stops.push(`black ${FADE_PX}px`);
  stops.push(right ? `black calc(100% - ${FADE_PX}px)` : "black 100%");
  if (right) stops.push("transparent 100%");
  return `linear-gradient(to right, ${stops.join(", ")})`;
}
