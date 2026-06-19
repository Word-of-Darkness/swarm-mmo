import React from "react";
import RoundButton from "./RoundButton";
import { TEXT_COLOR, FONT_FAMILY } from "./constants";

const radialBtnStyle: React.CSSProperties = {
  transition: "background 0.15s, transform 0.15s",
  color: TEXT_COLOR,
  fontSize: 11,
  fontWeight: 600,
  fontFamily: FONT_FAMILY,
};

export interface RadialMenuItem {
  label: React.ReactNode;
  sublabel?: string;
  action?: () => void;
  disabled?: boolean;
  active?: boolean;
}

export default function RadialMenu({
  items,
  x,
  y,
  radius = 60,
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
      {items.map((item, i) => {
        const angle = (i / items.length) * Math.PI * 2 - Math.PI / 2;
        const bx = x + radius * Math.cos(angle);
        const by = y + radius * Math.sin(angle);
        return (
          <RoundButton
            key={i}
            onClick={(e) => { e.stopPropagation(); if (item.action) item.action(); }}
            disabled={item.disabled}
            style={{
              ...radialBtnStyle,
              position: "absolute",
              left: bx - 22,
              top: by - 22,
              opacity: item.disabled ? 0.3 : 1,
              cursor: item.disabled ? "default" : "pointer",
              ...(item.active ? { background: "rgba(0,255,200,0.25)", border: "1px solid rgba(0,255,200,0.6)" } : {}),
            }}
          >
            {item.sublabel ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1.1 }}>
                <span>{item.label}</span>
                <span style={{ fontSize: 9 }}>{item.sublabel}</span>
              </div>
            ) : (
              item.label
            )}
          </RoundButton>
        );
      })}
    </div>
  );
}
