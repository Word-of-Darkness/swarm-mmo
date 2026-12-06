import React, { forwardRef } from "react";
import {
  ACCENT, ACCENT_INK, ACCENT_SOFT, FONT_FAMILY, FS, PANEL_BORDER, PANEL_INPUT_BORDER, RADIUS,
  SHADOW, SURFACE_BG, TEXT_MUTED, TEXT_COLOR,
} from "./theme";

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Centered glyph, typically a Lucide icon element, e.g. `<Zap size={18} />`. */
  icon: React.ReactNode;
  /** Short label, one word, set upright under the icon. RIM_MAX_CHARS in i18n/limits.ts is
   *  the budget a translation has to fit. */
  label?: string;
  /** On/off state for a toggle. Left undefined by buttons that are not toggles, so only
   *  real toggles report `aria-pressed`. */
  active?: boolean;
  /** The one button a control commits with: a solid accent fill. Reports no
   *  `aria-pressed`. */
  emphasis?: boolean;
  /**
   * `tile` (default): a rounded square with the label inside, for the HUD, the map tools and
   * the selection bar. `round`: a circle with the label on a small plate under it, for the
   * menus that ring a body on the map, where items sit on a circle around it.
   */
  shape?: "tile" | "round";
  /** `round` only: the circle's diameter in px. */
  size?: number;
}

/**
 * The icon button. Lucide icons stroke with `currentColor`, so the icon follows the
 * button's text colour. Hover and pressed tints come from the global stylesheet (`.hud`).
 */
const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, active, emphasis, shape = "tile", size = 56, style, disabled, className, ...rest },
  ref
) {
  const on = active || emphasis;
  const colours: React.CSSProperties = {
    background: emphasis ? ACCENT : active ? ACCENT_SOFT : SURFACE_BG,
    borderColor: on ? ACCENT : shape === "round" ? PANEL_INPUT_BORDER : PANEL_BORDER,
    color: emphasis ? ACCENT_INK : active ? ACCENT : TEXT_MUTED,
  };
  const base: React.CSSProperties = {
    position: "relative",
    borderWidth: 1,
    borderStyle: "solid",
    cursor: disabled ? "default" : "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    padding: 0,
    fontFamily: FONT_FAMILY,
    transition: "background 0.15s, border-color 0.15s",
    // 0.5 still reads as disabled next to a live button without losing the label.
    opacity: disabled ? 0.5 : 1,
    flexShrink: 0,
    ...colours,
  };
  const shapeStyle: React.CSSProperties = shape === "round"
    ? { width: size, height: size, borderRadius: "50%", boxShadow: SHADOW }
    : { minWidth: 52, height: 52, padding: "0 8px", borderRadius: RADIUS.md };

  return (
    <button
      ref={ref}
      disabled={disabled}
      className={["hud", className].filter(Boolean).join(" ")}
      // A toggle's on/off state, in the attribute its role allows: `aria-checked` for a
      // menu item that toggles, nothing for another menu item, `aria-pressed` for a plain
      // toggle button.
      {...(rest.role === "menuitemcheckbox"
        ? { "aria-checked": active ?? false }
        : rest.role
          ? {}
          : { "aria-pressed": active })}
      // A caller's own aria-label first, then the title, which is the fuller wording
      // ("Leaderboard" where the button says "Ranks"), then the label.
      aria-label={rest["aria-label"] ?? rest.title ?? label}
      style={{ ...base, ...shapeStyle, ...style }}
      {...rest}
    >
      <span aria-hidden="true" style={{ display: "flex", lineHeight: 0 }}>{icon}</span>
      {label && shape === "tile" && (
        <span aria-hidden="true" style={{ fontSize: FS.xs, fontWeight: 500, lineHeight: 1, whiteSpace: "nowrap" }}>
          {label}
        </span>
      )}
      {label && shape === "round" && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "100%",
            left: "50%",
            transform: "translate(-50%, 4px)",
            padding: "2px 6px",
            borderRadius: RADIUS.sm,
            background: SURFACE_BG,
            color: on ? ACCENT : TEXT_COLOR,
            fontSize: FS.xs,
            fontWeight: 600,
            lineHeight: 1.25,
            // Two lines at most for a long word pair ("Auto-upgrade"), centred, so a plate
            // never reaches the next item round the ring.
            width: "max-content",
            maxWidth: 84,
            textAlign: "center",
            pointerEvents: "none",
          }}
        >
          {label}
        </span>
      )}
    </button>
  );
});

export default IconButton;
