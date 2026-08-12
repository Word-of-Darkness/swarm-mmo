import React from "react";
import IconButton from "./IconButton";
import RadialCaption, { CAPTION_BLOCK_GAP, CAPTION_LINE_H } from "./RadialCaption";
import { clampRingCenter } from "./radialPlacement";
import { TEXT_COLOR, FONT_FAMILY } from "./constants";

const BTN_SIZE = 52;

export interface RadialMenuItem {
  /** Centered icon — typically a Lucide element. */
  icon: React.ReactNode;
  /** Short label curved along the button's lower rim. */
  label?: string;
  /** Straight-text lines for this button, rendered in the menu's caption below the
   *  ring. Use these for anything numeric: the curved rim only stays readable for one
   *  short word. Always shown, never hover-gated — the menu is opened by touch too, and
   *  a gate readout the player cannot see on a phone is no readout. When more than one
   *  item has a detail, each block is headed by its button's label. */
  detail?: string[];
  action?: () => void;
  disabled?: boolean;
  active?: boolean;
  /** `data-testid` for the button. Needed where a menu entry is the only route to an
   *  action on some screen size, as the top bar's More menu is on a phone. */
  testId?: string;
}

export default function RadialMenu({
  items,
  x: rawX,
  y: rawY,
  radius = 72,
  onClose,
  centerLabel,
}: {
  items: RadialMenuItem[];
  x: number;
  y: number;
  radius?: number;
  onClose: () => void;
  centerLabel?: string;
}) {
  // The caption collects every item's `detail`. It sits clear of the ring rather than
  // in its centre, so it holds for any item count — a 4-item menu puts buttons left and
  // right, straight through the centre band.
  const detailed = items.filter((it) => it.detail?.length);
  const headed = detailed.length > 1;
  const captionH =
    detailed.reduce((n, it) => n + it.detail!.length + (headed ? 1 : 0), 0) * CAPTION_LINE_H +
    (detailed.length - 1) * CAPTION_BLOCK_GAP +
    8;

  const ringEdge = radius + BTN_SIZE / 2 + 8;

  // The menu is a fixed overlay, so its coordinates are viewport-relative and the raw
  // ones can put buttons past an edge. Clamp before laying anything out, so the centre
  // label, the caption and the buttons all agree on where the ring is.
  const { x, y } = clampRingCenter(
    rawX,
    rawY,
    ringEdge,
    typeof window === "undefined" ? Infinity : window.innerWidth,
    typeof window === "undefined" ? Infinity : window.innerHeight,
  );

  return (
    <div
      data-testid="radial-menu"
      style={{ position: "fixed", inset: 0, zIndex: 100 }}
      onClick={onClose}
    >
      {centerLabel ? (
        <div
          style={{
            position: "absolute",
            left: x,
            top: y,
            transform: "translate(-50%, -50%)",
            color: TEXT_COLOR,
            fontSize: 12,
            fontWeight: 600,
            fontFamily: FONT_FAMILY,
            whiteSpace: "nowrap",
            pointerEvents: "none",
            textShadow: "0 0 4px rgba(0,0,0,0.8)",
          }}
        >
          {centerLabel}
        </div>
      ) : null}
      {detailed.length ? (
        <RadialCaption
          x={x}
          y={y}
          ringEdge={ringEdge}
          height={captionH}
          prefer="below"
          style={{ whiteSpace: "nowrap" }}
        >
          {detailed.map((item, i) => (
            <div key={i} style={{ marginTop: i > 0 ? CAPTION_BLOCK_GAP : 0 }}>
              {headed && item.label ? (
                <div style={{ fontWeight: 600, color: TEXT_COLOR }}>{item.label}</div>
              ) : null}
              {item.detail!.map((line, j) => (
                <div key={j}>{line}</div>
              ))}
            </div>
          ))}
        </RadialCaption>
      ) : null}
      {items.map((item, i) => {
        const angle = (i / items.length) * Math.PI * 2 - Math.PI / 2;
        const bx = x + radius * Math.cos(angle);
        const by = y + radius * Math.sin(angle);
        return (
          <IconButton
            key={i}
            icon={item.icon}
            label={item.label}
            active={item.active}
            disabled={item.disabled}
            data-testid={item.testId}
            size={BTN_SIZE}
            onClick={(e) => { e.stopPropagation(); if (item.action) item.action(); }}
            style={{
              position: "absolute",
              left: bx - BTN_SIZE / 2,
              top: by - BTN_SIZE / 2,
            }}
          />
        );
      })}
    </div>
  );
}
