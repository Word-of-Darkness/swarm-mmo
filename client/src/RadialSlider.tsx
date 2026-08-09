import React, { useRef, useState } from "react";
import RadialCaption, { CAPTION_LINE_H } from "./RadialCaption";
import { TEXT_COLOR, FONT_FAMILY, CYAN } from "./constants";

// The arc is an open ring with a gap at the bottom (for the Cancel/Auto controls).
// Angles are in the SVG y-down convention: 0°=right, 90°=bottom, 180°=left, 270°=top.
const GAP_DEG = 80;
const SWEEP_DEG = 360 - GAP_DEG; // arc travel
const START_DEG = 90 + GAP_DEG / 2; // left edge of the bottom gap
// Pointer must land within this many px of the ring to begin a drag.
const HIT_BAND = 36;
// `topLabel` is a headline plus one line of consequence. Fixed, so the caption knows
// its height without measuring.
const WARNING_LINES = 2;

export type RadialSliderMode = "percent" | "threshold";

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const s = polar(cx, cy, r, startDeg);
  const e = polar(cx, cy, r, endDeg);
  const large = endDeg - startDeg > 180 ? 1 : 0;
  // sweep-flag 1: increasing angle (clockwise in y-down screen space).
  return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
}

// Map the arc fraction t∈[0,1] to a value. `threshold` is logarithmic over
// [tMin, tMax] so the low end is fine-grained; `percent` is linear 1..100.
function tToValue(t: number, mode: RadialSliderMode, tMin: number, tMax: number): number {
  if (mode === "threshold") return Math.round(tMin * Math.pow(tMax / tMin, t));
  return Math.max(1, Math.round(t * 100));
}

function valueToT(value: number, mode: RadialSliderMode, tMin: number, tMax: number): number {
  if (mode === "threshold") {
    const clamped = Math.min(tMax, Math.max(tMin, value));
    return Math.log(clamped / tMin) / Math.log(tMax / tMin);
  }
  return Math.min(1, Math.max(0, value / 100));
}

export default function RadialSlider({
  x,
  y,
  mode,
  initialValue,
  centerLabel,
  topLabel,
  onCommit,
  onCancel,
  radius = 92,
  bottomControls,
  thresholdMin = 10,
  thresholdMax = 1000,
}: {
  x: number;
  y: number;
  mode: RadialSliderMode;
  initialValue?: number;
  centerLabel?: (value: number) => React.ReactNode;
  /** Two lines of caption shown clear of the dial, on the same overlay surface as the
   *  radial menu's item details. Used for warnings that must be read before committing
   *  (e.g. the intergalactic probe loss). Never intercepts pointer events. */
  topLabel?: React.ReactNode;
  onCommit: (value: number) => void;
  onCancel: () => void;
  radius?: number;
  bottomControls?: React.ReactNode;
  /** Lower/upper bound of the logarithmic `threshold` dial (ignored in percent mode). */
  thresholdMin?: number;
  thresholdMax?: number;
}) {
  const [t, setT] = useState(() =>
    initialValue != null ? valueToT(initialValue, mode, thresholdMin, thresholdMax) : 1
  );
  const draggingRef = useRef(false);
  const backdropPressRef = useRef(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  const value = tToValue(t, mode, thresholdMin, thresholdMax);

  // Pointer angle → clamped arc fraction. Points inside the bottom gap snap to
  // whichever end (0 or 1) they're nearest.
  const tFromPointer = (clientX: number, clientY: number) => {
    const deg = (Math.atan2(clientY - y, clientX - x) * 180) / Math.PI;
    const rel = (((deg - START_DEG) % 360) + 360) % 360;
    if (rel > SWEEP_DEG) return rel < (SWEEP_DEG + 360) / 2 ? 1 : 0;
    return Math.min(1, Math.max(0, rel / SWEEP_DEG));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const dx = e.clientX - x;
    const dy = e.clientY - y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (Math.abs(dist - radius) <= HIT_BAND) {
      draggingRef.current = true;
      overlayRef.current?.setPointerCapture(e.pointerId);
      setT(tFromPointer(e.clientX, e.clientY));
      e.stopPropagation();
    } else {
      backdropPressRef.current = true;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    setT(tFromPointer(e.clientX, e.clientY));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (draggingRef.current) {
      draggingRef.current = false;
      overlayRef.current?.releasePointerCapture?.(e.pointerId);
      onCommit(tToValue(tFromPointer(e.clientX, e.clientY), mode, thresholdMin, thresholdMax));
    } else if (backdropPressRef.current) {
      backdropPressRef.current = false;
      onCancel();
    }
  };

  const fillEnd = START_DEG + t * SWEEP_DEG;
  const handle = polar(x, y, radius, fillEnd);
  const gapCenter = polar(x, y, radius, 90); // bottom — where the controls sit

  return (
    <div
      ref={overlayRef}
      style={{ position: "fixed", inset: 0, zIndex: 100, touchAction: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "visible" }}>
        {/* Wide transparent hit ring so the thin visible track is easy to grab. */}
        <path d={describeArc(x, y, radius, START_DEG, START_DEG + SWEEP_DEG)} fill="none" stroke="transparent" strokeWidth={HIT_BAND * 2} />
        <path d={describeArc(x, y, radius, START_DEG, START_DEG + SWEEP_DEG)} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={6} strokeLinecap="round" />
        {t > 0 ? (
          <path d={describeArc(x, y, radius, START_DEG, fillEnd)} fill="none" stroke={CYAN} strokeWidth={6} strokeLinecap="round" />
        ) : null}
        <circle cx={handle.x} cy={handle.y} r={10} fill="#fff" stroke={CYAN} strokeWidth={3} />
      </svg>

      {/* Warning caption. Above the dial by default and flipped below when the dial
          opens near the top of the viewport, where the old fixed position clipped it.
          Never swallows pointer events, so a drag started here still moves the dial. */}
      {topLabel ? (
        <RadialCaption
          x={x}
          y={y}
          ringEdge={radius + 16}
          height={WARNING_LINES * CAPTION_LINE_H + 8}
          prefer="above"
        >
          {topLabel}
        </RadialCaption>
      ) : null}

      {/* Live value readout in the center. */}
      <div
        style={{
          position: "absolute",
          left: x,
          top: y,
          transform: "translate(-50%, -50%)",
          textAlign: "center",
          color: TEXT_COLOR,
          fontFamily: FONT_FAMILY,
          fontSize: 13,
          fontWeight: 600,
          lineHeight: 1.2,
          pointerEvents: "none",
          textShadow: "0 0 4px rgba(0,0,0,0.8)",
          whiteSpace: "nowrap",
        }}
      >
        {centerLabel ? centerLabel(value) : value}
      </div>

      {/* Controls in the bottom gap. stopPropagation so pressing them never starts a drag. */}
      {bottomControls ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: "absolute",
            left: gapCenter.x,
            top: gapCenter.y,
            transform: "translate(-50%, -50%)",
            display: "flex",
            gap: 10,
            alignItems: "center",
          }}
        >
          {bottomControls}
        </div>
      ) : null}
    </div>
  );
}
