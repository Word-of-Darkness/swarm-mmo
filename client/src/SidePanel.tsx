import React from "react";
import { useT } from "./i18n";
import { FONT_FAMILY, CYAN } from "./constants";
import { PANEL_BORDER, TEXT_FAINT } from "./PanelUI";

export default function SidePanel({
  title,
  open,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div
      className="side-panel"
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        height: "100%",
        width: 400,
        background: "rgba(10, 10, 20, 0.97)",
        borderLeft: `1px solid ${PANEL_BORDER}`,
        transform: open ? "translateX(0)" : "translateX(100%)",
        transition: "transform 0.25s ease",
        zIndex: 1100,
        display: "flex",
        flexDirection: "column",
        pointerEvents: open ? "auto" : "none",
        fontFamily: FONT_FAMILY,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "16px 16px 12px",
          borderBottom: `1px solid ${PANEL_BORDER}`,
          flexShrink: 0,
        }}
      >
        <span style={{ color: CYAN, fontWeight: 700, fontSize: "0.95rem" }}>{title}</span>
        <button
          onClick={onClose}
          style={{
            background: "none",
            border: "none",
            color: TEXT_FAINT,
            cursor: "pointer",
            fontSize: "1.2rem",
            lineHeight: 1,
            padding: "4px 8px",
          }}
          title={t("common.close")}
        >
          ✕
        </button>
      </div>

      {/* Content */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "16px",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {children}
      </div>
    </div>
  );
}
