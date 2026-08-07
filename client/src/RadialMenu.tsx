import React from "react";
import IconButton from "./IconButton";
import { TEXT_COLOR, FONT_FAMILY } from "./constants";

const BTN_SIZE = 52;

export interface RadialMenuItem {
  /** Centered icon — typically a Lucide element. */
  icon: React.ReactNode;
  /** Short label curved along the button's lower rim. */
  label?: string;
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
  centerLines,
}: {
  items: RadialMenuItem[];
  x: number;
  y: number;
  radius?: number;
  onClose: () => void;
  centerLabel?: string;
  /** Extra straight-text lines under `centerLabel`. Use these for anything numeric:
   *  the curved rim labels on the buttons only stay readable for one short word. */
  centerLines?: string[];
}) {
  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 100 }}
      onClick={onClose}
    >
      {centerLabel || centerLines?.length ? (
        <div
          style={{
            position: "absolute",
            left: x,
            top: y,
            transform: "translate(-50%, -50%)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 2,
            color: TEXT_COLOR,
            fontSize: 12,
            fontWeight: 600,
            fontFamily: FONT_FAMILY,
            whiteSpace: "nowrap",
            pointerEvents: "none",
            textShadow: "0 0 4px rgba(0,0,0,0.9), 0 0 4px rgba(0,0,0,0.9)",
          }}
        >
          {centerLabel ? <div>{centerLabel}</div> : null}
          {centerLines?.map((line, i) => (
            <div key={i} style={{ fontSize: 11, fontWeight: 500, color: "#e8e8f2" }}>
              {line}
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
