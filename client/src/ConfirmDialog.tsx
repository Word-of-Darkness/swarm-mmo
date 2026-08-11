import { useEffect } from "react";
import { useT } from "./i18n";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { FONT_FAMILY, CYAN } from "./constants";
import { panelButtonStyle, TEXT_MUTED, TEXT_STRONG } from "./PanelUI";

/**
 * Reusable confirmation modal. Every premium-currency (credit) spend routes
 * through this before its reducer fires — the reducer is only called from
 * `onConfirm`. Renders above the side panels (zIndex > 1100).
 *
 * Portalled to document.body, and that is load-bearing rather than tidiness. Most callers
 * render this inside a SidePanel, which sets a `transform` for its slide-in. A transformed
 * ancestor becomes the containing block for `position: fixed` descendants, so in place the
 * backdrop's `inset: 0` resolved against the 400px panel instead of the viewport: nothing
 * outside the panel was dimmed, and the map, the top bar and the panel's own controls
 * stayed clickable underneath a confirmation. The stacking context was scoped the same
 * way. Rendering outside that subtree is what makes the overlay cover the screen.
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
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;

      // While it is open, the dialog owns both keys outright: nothing else may act on
      // them, and neither may the browser.
      //
      // Capture on window, so this runs ahead of every other window listener whatever
      // order they were bound in, and stops the event before it reaches any of them.
      // GameCanvas keeps its own keydown listener there and treats Escape as "back out one
      // layer" — close the open menu, else clear the selection, else leave box-select
      // mode. It has no way to know a panel opened a dialog (it guards only against the
      // collapse dialog, whose state it owns), so dismissing a spend confirmation from
      // CosmeticsPanel, TechPanel or CommandCenterPanel also threw away the player's map
      // selection. One keypress, two layers, and the second one silent.
      //
      // preventDefault is the other half, and it is about Enter. Opening this dialog means
      // clicking a button, which leaves that button focused, and Enter activates a focused
      // button. Without this the one keypress both confirmed the spend and re-opened the
      // dialog behind itself, so a successful confirm looked like a failed one.
      e.preventDefault();
      e.stopImmediatePropagation();

      if (e.key === "Escape") onCancel();
      else onConfirm();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onConfirm, onCancel]);

  if (!open) return null;

  return createPortal(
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
            <X size={15} />{t("common.cancel")}</button>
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
    </div>,
    document.body,
  );
}
