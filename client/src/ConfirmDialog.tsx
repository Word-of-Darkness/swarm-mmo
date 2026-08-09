import { useEffect } from "react";
import { Check, X } from "lucide-react";
import { FONT_FAMILY, CYAN } from "./constants";
import { panelButtonStyle, TEXT_MUTED, TEXT_STRONG } from "./PanelUI";

/**
 * Reusable confirmation modal. Every premium-currency (credit) spend routes
 * through this before its reducer fires — the reducer is only called from
 * `onConfirm`. Renders above the side panels (zIndex > 1100).
 */
export default function ConfirmDialog({
  open,
  title,
  detail,
  confirmLabel = "Confirm",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  detail?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
      if (e.key === "Enter") onConfirm();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onConfirm, onCancel]);

  if (!open) return null;

  return (
    <div
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.6)",
        zIndex: 2000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: FONT_FAMILY,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 320,
          maxWidth: "90vw",
          background: "rgba(12, 12, 24, 0.99)",
          border: `1px solid ${CYAN}`,
          borderRadius: 10,
          padding: 20,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          boxShadow: "0 8px 40px rgba(0, 0, 0, 0.6)",
        }}
      >
        <div style={{ color: TEXT_STRONG, fontSize: "0.95rem", fontWeight: 700 }}>{title}</div>
        {detail && (
          <div style={{ color: TEXT_MUTED, fontSize: "0.82rem", lineHeight: 1.5 }}>{detail}</div>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <button
            onClick={onCancel}
            style={{
              ...panelButtonStyle({ tone: "neutral", size: "lg" }),
              flex: 1,
              padding: "9px 0",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <X size={15} /> Cancel
          </button>
          {/* The one solid button in the app. This is the last step before a credit
              spend, so it reads louder than a panel action. */}
          <button
            onClick={onConfirm}
            style={{
              flex: 1,
              fontSize: "0.8rem",
              fontFamily: FONT_FAMILY,
              fontWeight: 700,
              padding: "9px 0",
              background: CYAN,
              color: "#04040a",
              border: `1px solid ${CYAN}`,
              borderRadius: 6,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <Check size={15} /> {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
