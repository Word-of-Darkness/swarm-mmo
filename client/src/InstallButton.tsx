import { useState } from "react";
import { useT } from "./i18n";
import { Download } from "lucide-react";
import IconButton from "./IconButton";
import { useInstallPrompt } from "./installPrompt";
import { CYAN, FONT_FAMILY } from "./constants";

export default function InstallButton() {
  const t = useT();
  const { canInstall, needsIosInstructions, install } = useInstallPrompt();
  const [showIosHelp, setShowIosHelp] = useState(false);

  if (!canInstall && !needsIosInstructions) return null;

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <IconButton
        icon={<Download size={18} />}
        label={t("install.label")}
        active={showIosHelp}
        onClick={() => {
          if (needsIosInstructions) setShowIosHelp((v) => !v);
          else void install();
        }}
        title={t("install.title")}
      />
      {showIosHelp && (
        <div
          style={{
            position: "absolute",
            top: 60,
            left: 0,
            width: 220,
            zIndex: 1001,
            background: "rgba(10, 10, 20, 0.97)",
            border: `1px solid ${CYAN}33`,
            borderRadius: 12,
            padding: "12px 14px",
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontFamily: FONT_FAMILY,
            boxShadow: "0 4px 24px rgba(0, 229, 255, 0.1)",
          }}
        >
          <div style={{ flex: 1 }}>
            <div style={{ color: "#fff", fontSize: "0.85rem", fontWeight: 600 }}>{t("install.cta")}</div>
            <div style={{ color: "#99a", fontSize: "0.75rem", marginTop: 2, lineHeight: 1.4 }}>
              Tap the Share button in the browser toolbar, then Add to Home Screen.
            </div>
          </div>
          <button
            onClick={() => setShowIosHelp(false)}
            style={{
              background: "none",
              border: "none",
              color: "#667",
              cursor: "pointer",
              fontSize: "1.1rem",
              padding: "0 2px",
              lineHeight: 1,
            }}
          >
            x
          </button>
        </div>
      )}
    </div>
  );
}
