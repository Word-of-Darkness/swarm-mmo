import { useEffect, useState } from "react";
import { FONT_FAMILY, CYAN } from "./constants";

const DISMISSED_KEY = "pwa_install_dismissed";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Don't show if already installed or previously dismissed
    if (window.matchMedia("(display-mode: standalone)").matches) return;
    if (sessionStorage.getItem(DISMISSED_KEY)) return;

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setVisible(false);
    }
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    setVisible(false);
    sessionStorage.setItem(DISMISSED_KEY, "1");
  };

  if (!visible) return null;

  return (
    <div
      style={{
        position: "fixed",
        bottom: 16,
        left: 16,
        right: 16,
        zIndex: 2000,
        background: "rgba(10, 10, 20, 0.97)",
        border: `1px solid ${CYAN}33`,
        borderRadius: 12,
        padding: "14px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        fontFamily: FONT_FAMILY,
        boxShadow: `0 4px 24px rgba(0, 229, 255, 0.1)`,
      }}
    >
      <div style={{ flex: 1 }}>
        <div style={{ color: "#fff", fontSize: "0.85rem", fontWeight: 600 }}>Install SWARM</div>
        <div style={{ color: "#99a", fontSize: "0.75rem", marginTop: 2 }}>
          Add to home screen for the best experience
        </div>
      </div>
      <button
        onClick={handleInstall}
        style={{
          background: CYAN,
          color: "#000",
          border: "none",
          borderRadius: 6,
          padding: "8px 14px",
          fontSize: "0.78rem",
          fontWeight: 700,
          cursor: "pointer",
          fontFamily: FONT_FAMILY,
          whiteSpace: "nowrap",
        }}
      >
        Install
      </button>
      <button
        onClick={handleDismiss}
        style={{
          background: "none",
          border: "none",
          color: "#667",
          cursor: "pointer",
          fontSize: "1.1rem",
          padding: "4px 6px",
          lineHeight: 1,
        }}
      >
        x
      </button>
    </div>
  );
}
