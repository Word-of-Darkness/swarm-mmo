import React from "react";
import IconButton from "./IconButton";
import { TEXT_COLOR, FONT_FAMILY } from "./constants";

const BTN_SIZE = 52;
const CAPTION_LINE_H = 14;
const CAPTION_BLOCK_GAP = 6;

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
}

export default function RadialMenu({
  items,
  x,
  y,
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

  // Below the ring by default, flipped above when that would run off the bottom of
  // the viewport. Menu coordinates are already viewport-relative (position: fixed).
  const ringEdge = radius + BTN_SIZE / 2 + 8;
  const spaceBelow = typeof window === "undefined" ? Infinity : window.innerHeight - (y + ringEdge);
  const captionAbove = spaceBelow < captionH;

  return (
    <div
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
        <div
          style={{
            position: "absolute",
            left: x,
            top: captionAbove ? y - ringEdge : y + ringEdge,
            transform: captionAbove ? "translate(-50%, -100%)" : "translate(-50%, 0)",
            padding: "4px 8px",
            borderRadius: 6,
            background: "rgba(8,8,15,0.82)",
            border: "1px solid rgba(255,255,255,0.15)",
            color: "#e8e8f2",
            fontSize: 11,
            fontWeight: 500,
            lineHeight: `${CAPTION_LINE_H}px`,
            fontFamily: FONT_FAMILY,
            whiteSpace: "nowrap",
            textAlign: "center",
            pointerEvents: "none",
          }}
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
        </div>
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
