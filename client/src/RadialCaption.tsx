/* eslint-disable react-refresh/only-export-components --
   `captionAbove` is this component's own placement rule, split out only so it can be
   tested without a DOM. A separate module for one pure function would hide it. */
import React from "react";
import OverlayChip from "./OverlayChip";

/** Line height of one caption line. Callers size their caption in multiples of it. */
export const CAPTION_LINE_H = 14;
/** Gap between two caption blocks in a menu whose items each carry a detail. */
export const CAPTION_BLOCK_GAP = 6;

/**
 * Which side of the ring the caption sits on. Kept pure so the flip is testable
 * without a DOM: `viewportH` is the caller's window height, or Infinity when there
 * is no window (SSR), in which case the preferred side wins.
 *
 * The caption stays on its preferred side unless it does not fit there and does fit
 * on the other one. A caption that fits nowhere stays put rather than flipping into
 * an equally bad position.
 */
export function captionAbove(
  y: number,
  ringEdge: number,
  height: number,
  prefer: "above" | "below",
  viewportH: number,
): boolean {
  const preferAbove = prefer === "above";
  if (!Number.isFinite(viewportH)) return preferAbove;
  const fitsAbove = y - ringEdge >= height;
  const fitsBelow = viewportH - (y + ringEdge) >= height;
  if (preferAbove) return fitsAbove || !fitsBelow;
  return !fitsBelow && fitsAbove;
}

/**
 * The readout that sits clear of a radial control's ring: the menu's item details and
 * the attack dial's intergalactic warning are both this. Drawn on the shared overlay
 * surface, and never a pointer target — a press that lands on it still reaches the
 * control underneath.
 *
 * `height` is supplied rather than measured so the side is decided in the same pass
 * that positions it; measuring would cost a frame in the wrong place.
 */
export default function RadialCaption({
  x,
  y,
  ringEdge,
  height,
  prefer = "below",
  style,
  children,
}: {
  x: number;
  y: number;
  /** Distance from the control's centre to the outside of its ring. */
  ringEdge: number;
  /** Rendered height of the caption in px, including its padding. */
  height: number;
  prefer?: "above" | "below";
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  // Menu coordinates are viewport-relative (the overlay is position: fixed).
  const viewportH = typeof window === "undefined" ? Infinity : window.innerHeight;
  const above = captionAbove(y, ringEdge, height, prefer, viewportH);

  return (
    <OverlayChip
      style={{
        position: "absolute",
        left: x,
        top: above ? y - ringEdge : y + ringEdge,
        transform: above ? "translate(-50%, -100%)" : "translate(-50%, 0)",
        lineHeight: `${CAPTION_LINE_H}px`,
        pointerEvents: "none",
        ...style,
      }}
    >
      {children}
    </OverlayChip>
  );
}
