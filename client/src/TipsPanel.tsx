import { useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Lightbulb, X } from "lucide-react";
import { useT } from "./i18n";
import type { Key } from "./i18n";
import { CYAN, FONT_FAMILY } from "./constants";
import { panelButtonStyle, TEXT_FAINT, TEXT_MUTED, TEXT_STRONG } from "./PanelUI";
import { eligibleTips, firstTipIndex, setTipsEnabled, tipsEnabled } from "./tips";
import { useInstallPrompt } from "./installPrompt";
import { useViewport } from "./useViewport";

/**
 * One random tip, on every load of the game screen.
 *
 * Close dismisses it for this load and it returns on the next one; Don't show again writes
 * the preference, which the Account panel can turn back on. There is no button that reopens
 * this, by design — the Help button already leads to the wiki, which says all of it at
 * length.
 *
 * Portalled to document.body, which is load-bearing for the same reason it is in
 * ConfirmDialog: a transformed ancestor becomes the containing block for `position: fixed`,
 * and the panels set a transform to slide in. Nothing renders this from inside a panel
 * today, so it is insurance rather than a fix.
 *
 * zIndex sits below ConfirmDialog's 2000 rather than tying with it. Two portalled siblings
 * at the same z-index resolve by DOM order, and panel-hardening.spec.ts cancels a
 * credit-spend confirmation by clicking its backdrop in the corner.
 */
export default function TipsPanel() {
  const t = useT();
  const { phone } = useViewport();
  const { canInstall, needsIosInstructions } = useInstallPrompt();

  // Latched at mount, not read live. `tipsEnabled()` is also what the Account panel's
  // checkbox writes, and a checkbox that made this modal appear over the panel the player
  // is reading would be a worse answer than one that takes effect on the next load.
  const [open, setOpen] = useState(() => tipsEnabled());

  const tips = eligibleTips({ phone, canInstall: canInstall || needsIosInstructions });
  const [index, setIndex] = useState(() => firstTipIndex(tips.length));

  if (!open || tips.length === 0) return null;

  // The eligible list can shrink under us: `beforeinstallprompt` arrives after mount, and
  // `appinstalled` takes the install tip away again. Modulo rather than a clamp, so the
  // cycle stays a cycle.
  const tip = tips[index % tips.length];
  const body = (t as (key: Key, ...args: number[]) => string)(
    `tips.${tip.key}.body` as Key,
    ...(tip.args ?? []),
  );

  const dismiss = () => setOpen(false);
  const hideForGood = () => {
    setTipsEnabled(false);
    setOpen(false);
  };

  return createPortal(
    <div
      onClick={dismiss}
      data-testid="tips-panel"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.6)",
        zIndex: 1900,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: FONT_FAMILY,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 380,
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            color: TEXT_FAINT,
            fontSize: "0.65rem",
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          <Lightbulb size={13} />
          {t("tips.heading")}
        </div>

        <div style={{ color: TEXT_STRONG, fontSize: "0.95rem", fontWeight: 700 }}>
          {t(`tips.${tip.key}.title` as Key)}
        </div>
        <div
          data-testid="tips-body"
          style={{ color: TEXT_MUTED, fontSize: "0.82rem", lineHeight: 1.5 }}
        >
          {body}
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <button
            onClick={dismiss}
            data-testid="tips-close"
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
            <X size={15} />
            {t("common.close")}
          </button>
          {/* Disabled at one eligible tip, which a phone with no install route reaches. */}
          <button
            onClick={() => setIndex((i) => (i + 1) % tips.length)}
            disabled={tips.length < 2}
            data-testid="tips-next"
            style={{
              ...panelButtonStyle({ size: "lg", filled: true, enabled: tips.length > 1 }),
              flex: 1,
              padding: "9px 0",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            {t("tips.next")}
            <ArrowRight size={15} />
          </button>
        </div>

        <button
          onClick={hideForGood}
          data-testid="tips-hide"
          style={{
            fontSize: "0.72rem",
            fontFamily: FONT_FAMILY,
            padding: "4px 0",
            background: "none",
            color: TEXT_FAINT,
            border: "none",
            cursor: "pointer",
          }}
        >
          {t("tips.dontShow")}
        </button>
      </div>
    </div>,
    document.body,
  );
}
