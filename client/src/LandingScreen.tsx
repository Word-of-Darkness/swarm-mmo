import { useState, type CSSProperties, type MouseEvent } from "react";
import { useT } from "./i18n";
import { FONT_FAMILY, CYAN } from "./constants";
import VerificationForm from "./VerificationForm";

/**
 * The screen behind the game. "/" is a server-rendered landing page that links here,
 * so most visitors arrive with `entering` set and never see the button: what is left
 * is the surface for a failed connection, a world still being generated, and a manual
 * retry.
 */
export function LandingScreen({ onPlay, onLogin, connectFailed, onRetry, guestError, generating, entering }: { onPlay: () => void; onLogin: () => void; connectFailed?: boolean; onRetry?: () => void; guestError?: string | null; generating?: boolean; entering?: boolean }) {
  const t = useT();
  const [clicked, setClicked] = useState(false);

  // Reset loading state when connection fails or a guest session is rejected.
  // Adjusting state during render (instead of in an effect) is the documented
  // pattern for reacting to a changed prop.
  const hasError = Boolean(connectFailed || guestError);
  const [prevHasError, setPrevHasError] = useState(hasError);
  if (hasError !== prevHasError) {
    setPrevHasError(hasError);
    if (hasError) setClicked(false);
  }

  // An entry started by the URL counts as loading too, but an error ends it: the
  // button has to come back for the retry, and `entering` does not clear itself.
  const loading = clicked || (Boolean(entering) && !hasError);

  const handlePlay = () => {
    if (loading) return;
    setClicked(true);
    onPlay();
  };

  const handleRetry = () => {
    setClicked(true);
    if (onRetry) onRetry();
  };

  return (
    <div
      style={{
        position: "relative",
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
          marginBottom: 12,
          userSelect: "none",
        }}
      >
        SWARM
      </h1>
      {/* The H1 is the logo word, so this line carries what the game actually is, for
          anyone who reaches this screen without having read the landing page. */}
      <p
        style={{
          color: "#8a8aa8",
          fontSize: "clamp(0.8rem, 2.6vw, 0.98rem)",
          letterSpacing: "0.04em",
          textAlign: "center",
          padding: "0 20px",
          marginBottom: 34,
          userSelect: "none",
        }}
      >
        Free online space strategy MMO — conquer the galaxy in your browser
      </p>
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
            {loading ? t("landing.connecting") : t("landing.retry")}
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
          data-testid="play"
        >
          {generating ? t("landing.generating") : loading ? t("landing.connecting") : t("landing.play")}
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
      <LandingFooter />
    </div>
  );
}

/**
 * Footer on the entry screen: a way out to the pages that are not the game. The prose
 * that used to sit here was there because "/" rendered nothing a crawler could read;
 * the server-rendered landing page carries it now, so this is links only.
 */
function LandingFooter() {
  const link: CSSProperties = {
    color: "#7a7a96",
    textDecoration: "none",
    borderBottom: "1px solid transparent",
  };
  const hover = (on: boolean) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.currentTarget.style.color = on ? CYAN : "#7a7a96";
  };
  return (
    <footer
      className="landing-footer"
      style={{
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        padding: "0 20px 18px",
        textAlign: "center",
        fontSize: "0.78rem",
        lineHeight: 1.6,
        color: "#55556b",
      }}
    >
      <nav style={{ display: "flex", gap: 16, justifyContent: "center", flexWrap: "wrap" }}>
        <a href="/" style={link} onMouseOver={hover(true)} onMouseOut={hover(false)}>
          Home
        </a>
        <a href="/wiki" style={link} onMouseOver={hover(true)} onMouseOut={hover(false)}>
          How to Play
        </a>
        <a href="/wiki/strategy" style={link} onMouseOver={hover(true)} onMouseOut={hover(false)}>
          Strategy
        </a>
        <a href="/leaderboard" style={link} onMouseOver={hover(true)} onMouseOut={hover(false)}>
          Leaderboard
        </a>
        <a
          href="https://discord.gg/82mEuFVGdN"
          rel="noopener"
          style={link}
          onMouseOver={hover(true)}
          onMouseOut={hover(false)}
        >
          Discord
        </a>
      </nav>
    </footer>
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
