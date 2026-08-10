import React, { useState } from "react";
import { useT, hasKey, type Key, type TFunc } from "./i18n";

/**
 * An API failure as a sentence. The endpoint may answer with a catalogue key, with
 * English of its own, or with nothing at all; only the first can be translated, and
 * the second still beats a generic fallback.
 */
function apiErrorText(reported: string | null | undefined, fallback: Key, t: TFunc): string {
  if (reported && hasKey(reported)) return t(reported);
  return reported || t(fallback);
}
import { FONT_FAMILY, CYAN } from "./constants";
import { panelButtonStyle, panelInputStyle, TEXT_FAINT, TEXT_MUTED, TONE_DANGER } from "./PanelUI";
import { reconnectWithToken } from "./db";

interface Props {
  /** Called when verification succeeds */
  onVerified: () => void;
  /** Called to cancel the flow (optional — hides cancel button if omitted) */
  onCancel?: () => void;
  /** Placeholder for the email input */
  emailPlaceholder?: string;
  /** Style variant: "panel" for compact side-panel usage, "page" for full-screen */
  variant?: "panel" | "page";
  /** External error to display */
  error?: string;
  /** Clear external error */
  onErrorClear?: () => void;
}

/**
 * Throws a catalogue key when the API names one, and the API's own English otherwise.
 *
 * Not translated here: this is a module-level helper with no component to hold a locale,
 * and the endpoint knows what went wrong far better than a generic message does.
 * `apiErrorText` turns whichever it is into a sentence at the call site.
 */
async function sendVerificationEmail(email: string, token: string): Promise<void> {
  const res = await fetch("/api/send-verification-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, token }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.code || data.error || "verify.error.sendFailed");
}

export default function VerificationForm({
  onVerified,
  onCancel,
  emailPlaceholder = "email@example.com",
  variant = "panel",
  error: externalError,
  onErrorClear,
}: Props) {
  const t = useT();
  const [step, setStepRaw] = useState<"email" | "code">(() => {
    return sessionStorage.getItem("verification_step") === "code" ? "code" : "email";
  });
  const [email, setEmail] = useState(() => sessionStorage.getItem("verification_email") || "");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const setStep = (s: "email" | "code") => {
    setStepRaw(s);
    sessionStorage.setItem("verification_step", s);
  };

  const displayError = externalError || error;

  const handleRequestLink = async () => {
    if (!email.includes("@")) {
      setError(t("verify.error.badEmail"));
      return;
    }
    setSending(true);
    setError("");
    onErrorClear?.();
    try {
      await sendVerificationEmail(email, localStorage.getItem("spacetimedb_token") || "");
      sessionStorage.setItem("verification_email", email);
      setStep("code");
    } catch (err: unknown) {
      setError(apiErrorText(err instanceof Error ? err.message : null, "verify.error.sendFailed", t));
    } finally {
      setSending(false);
    }
  };

  const handleVerify = async () => {
    if (code.length !== 6) {
      setError(t("verify.error.badCode"));
      return;
    }
    setSending(true);
    setError("");
    onErrorClear?.();
    try {
      const res = await fetch("/api/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, token: localStorage.getItem("spacetimedb_token") || "" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(apiErrorText(data.code || data.error, "verify.error.failed", t));
        return;
      }
      // If this device was linked as an alias of an existing account, reconnect
      // with its own token so the primary identity resolves on (re)connect.
      if (data.linked) {
        reconnectWithToken(localStorage.getItem("spacetimedb_token") || "");
      }
      sessionStorage.removeItem("verification_step");
      sessionStorage.removeItem("verification_email");
      onVerified();
    } catch {
      setError(t("verify.error.failed"));
    } finally {
      setSending(false);
    }
  };

  const isPage = variant === "page";

  const inputStyle: React.CSSProperties = isPage
    ? {
        fontSize: "1.2rem",
        fontFamily: FONT_FAMILY,
        padding: "12px 16px",
        background: "transparent",
        color: "#fff",
        border: "1px solid #334",
        borderRadius: 6,
        outline: "none",
        width: "min(260px, 80vw)",
        textAlign: "center",
      }
    : { ...panelInputStyle, fontSize: "0.8rem", padding: "8px 10px" };

  // The page variant belongs to the landing screen and keeps its own larger type; only
  // the panel variant draws from the shared panel language.
  const btnStyle: React.CSSProperties = isPage
    ? {
        fontSize: "1rem",
        fontFamily: FONT_FAMILY,
        fontWeight: "bold",
        padding: "10px 32px",
        background: "transparent",
        color: CYAN,
        border: `1px solid ${CYAN}`,
        borderRadius: 6,
        cursor: "pointer",
        letterSpacing: "0.1em",
      }
    : panelButtonStyle({ size: "lg", block: true });

  const secondaryBtnStyle: React.CSSProperties = isPage
    ? { ...btnStyle, color: TEXT_FAINT, borderColor: "#334" }
    : panelButtonStyle({ tone: "neutral", size: "lg", block: true });

  const hintStyle: React.CSSProperties = {
    color: isPage ? TEXT_MUTED : TEXT_FAINT,
    fontSize: isPage ? "0.9rem" : "0.75rem",
    marginBottom: isPage ? 8 : 0,
  };

  return (
    <>
      {step === "email" ? (
        <>
          <div style={hintStyle}>Enter your email to log in</div>
          <input
            type="email"
            placeholder={emailPlaceholder}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleRequestLink()}
            style={inputStyle}
            autoFocus
          />
          <button onClick={handleRequestLink} disabled={sending} style={btnStyle}>
            {sending ? t("verify.sending") : t("verify.sendCode")}
          </button>
          {onCancel && (
            <button
              onClick={onCancel}
              style={secondaryBtnStyle}
            >
              Cancel
            </button>
          )}
        </>
      ) : (
        <>
          <div style={hintStyle}>{t("verify.checkEmail")}</div>
          <input
            type="text"
            placeholder={t("verify.codePlaceholder")}
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && handleVerify()}
            style={inputStyle}
            autoFocus
          />
          <button onClick={handleVerify} disabled={sending} style={btnStyle}>
            {sending ? t("verify.verifying") : t("verify.verify")}
          </button>
          <button
            onClick={() => { setStep("email"); setCode(""); setError(""); }}
            style={secondaryBtnStyle}
          >
            Re-enter Email
          </button>
          {onCancel && (
            <button
              onClick={onCancel}
              style={secondaryBtnStyle}
            >
              Cancel
            </button>
          )}
        </>
      )}
      {displayError && (
        <div style={{ color: TONE_DANGER, fontSize: isPage ? "0.85rem" : "0.75rem" }}>
          {displayError}
        </div>
      )}
    </>
  );
}
