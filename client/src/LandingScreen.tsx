import { useState } from "react";
import { FONT_FAMILY, CYAN } from "./constants";
import VerificationForm from "./VerificationForm";

export function LandingScreen({ onPlay, onLogin, connectFailed, onRetry, guestError, generating }: { onPlay: () => void; onLogin: () => void; connectFailed?: boolean; onRetry?: () => void; guestError?: string | null; generating?: boolean }) {
  const [loading, setLoading] = useState(false);

  // Reset loading state when connection fails or a guest session is rejected.
  // Adjusting state during render (instead of in an effect) is the documented
  // pattern for reacting to a changed prop.
  const hasError = Boolean(connectFailed || guestError);
  const [prevHasError, setPrevHasError] = useState(hasError);
  if (hasError !== prevHasError) {
    setPrevHasError(hasError);
    if (hasError) setLoading(false);
  }

  const handlePlay = () => {
    if (loading) return;
    setLoading(true);
    onPlay();
  };

  const handleRetry = () => {
    setLoading(true);
    if (onRetry) onRetry();
  };

  return (
    <div
      style={{
        width: "100vw",
        height: "100dvh",
        background: "#08080f",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: FONT_FAMILY,
        overflow: "hidden",
      }}
    >
      <h1
        style={{
          fontSize: "clamp(2.5rem, 8vw, 6rem)",
          fontWeight: 900,
          color: CYAN,
          textShadow: "0 0 40px rgba(0,229,255,0.5), 0 0 80px rgba(0,229,255,0.2)",
          letterSpacing: "0.2em",
          marginBottom: 40,
          userSelect: "none",
        }}
      >
        SWARM
      </h1>
      {connectFailed ? (
        <>
          <p style={{ color: "#f44", fontSize: "0.95rem", marginBottom: 16 }}>
            Connection failed. Server may be down.
          </p>
          <button
            onClick={handleRetry}
            style={{
              fontSize: "1.5rem",
              fontFamily: FONT_FAMILY,
              fontWeight: "bold",
              padding: "16px 48px",
              background: loading ? CYAN : "transparent",
              color: loading ? "#000" : CYAN,
              border: `2px solid ${CYAN}`,
              borderRadius: 8,
              cursor: loading ? "default" : "pointer",
              letterSpacing: "0.15em",
              transition: "background 0.2s, color 0.2s",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            {loading ? "CONNECTING..." : "RETRY"}
          </button>
        </>
      ) : (
        <>
        {generating ? (
          <p style={{ color: CYAN, fontSize: "0.95rem", marginBottom: 16, maxWidth: 360, textAlign: "center" }}>
            Generating your world…
          </p>
        ) : guestError && (
          <p style={{ color: "#f44", fontSize: "0.95rem", marginBottom: 16, maxWidth: 360, textAlign: "center" }}>
            {guestError}
          </p>
        )}
        <button
          onClick={handlePlay}
          style={{
            fontSize: "1.5rem",
            fontFamily: FONT_FAMILY,
            fontWeight: "bold",
            padding: "16px 48px",
            background: loading ? CYAN : "transparent",
            color: loading ? "#000" : CYAN,
            border: `2px solid ${CYAN}`,
            borderRadius: 8,
            cursor: loading ? "default" : "pointer",
            letterSpacing: "0.15em",
            transition: "background 0.2s, color 0.2s",
            WebkitTapHighlightColor: "transparent",
          }}
          onMouseOver={(e) => {
            if (!loading) {
              e.currentTarget.style.background = CYAN;
              e.currentTarget.style.color = "#000";
            }
          }}
          onMouseOut={(e) => {
            if (!loading) {
              e.currentTarget.style.background = "transparent";
              e.currentTarget.style.color = CYAN;
            }
          }}
        >
          {generating ? "GENERATING…" : loading ? "CONNECTING..." : "PLAY"}
        </button>
        </>
      )}
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault();
          onLogin();
        }}
        style={{
          marginTop: 20,
          color: "#667",
          fontSize: "0.85rem",
          cursor: "pointer",
          textDecoration: "none",
          transition: "color 0.2s",
        }}
        onMouseOver={(e) => (e.currentTarget.style.color = CYAN)}
        onMouseOut={(e) => (e.currentTarget.style.color = "#667")}
      >
        Login
      </a>
    </div>
  );
}

export function LoginScreen({ onDone }: { onDone: () => void }) {
  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        background: "#08080f",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: FONT_FAMILY,
        gap: 16,
      }}
    >
      <VerificationForm
        variant="page"
        onVerified={() => onDone()}
      />
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault();
          onDone();
        }}
        style={{ color: "#445", fontSize: "0.8rem", marginTop: 12, textDecoration: "none" }}
      >
        Skip — play as guest
      </a>
    </div>
  );
}
