import React, { useState } from "react";
import { FONT_FAMILY, CYAN } from "./constants";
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

async function sendVerificationEmail(email: string, token: string): Promise<void> {
  const res = await fetch("/api/send-verification-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, token }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed to send email");
}

export default function VerificationForm({
  onVerified,
  onCancel,
  emailPlaceholder = "email@example.com",
  variant = "panel",
  error: externalError,
  onErrorClear,
}: Props) {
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
      setError("Enter a valid email");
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
      setError(err instanceof Error ? err.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  };

  const handleVerify = async () => {
    if (code.length !== 6) {
      setError("Enter the 6-digit code");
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
        setError(data.error || "Verification failed");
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
      setError("Verification failed");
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
    : {
        fontSize: "0.85rem",
        fontFamily: FONT_FAMILY,
        padding: "8px 10px",
        background: "#111118",
        color: "#fff",
        border: "1px solid #334",
        borderRadius: 4,
        outline: "none",
        width: "100%",
        boxSizing: "border-box" as const,
      };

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
    : {
        fontSize: "0.8rem",
        fontFamily: FONT_FAMILY,
        fontWeight: "bold",
        padding: "7px 16px",
        background: "transparent",
        color: CYAN,
        border: `1px solid ${CYAN}`,
        borderRadius: 4,
        cursor: "pointer",
        letterSpacing: "0.05em",
        width: "100%",
      };

  const hintStyle: React.CSSProperties = {
    color: isPage ? "#99a" : "#667",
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
            {sending ? "Sending…" : "Send Code"}
          </button>
          {onCancel && (
            <button
              onClick={onCancel}
              style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
            >
              Cancel
            </button>
          )}
        </>
      ) : (
        <>
          <div style={hintStyle}>Check your email for a 6-digit code</div>
          <input
            type="text"
            placeholder="000000"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && handleVerify()}
            style={inputStyle}
            autoFocus
          />
          <button onClick={handleVerify} disabled={sending} style={btnStyle}>
            {sending ? "Verifying…" : "Verify"}
          </button>
          <button
            onClick={() => { setStep("email"); setCode(""); setError(""); }}
            style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
          >
            Re-enter Email
          </button>
          {onCancel && (
            <button
              onClick={onCancel}
              style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
            >
              Cancel
            </button>
          )}
        </>
      )}
      {displayError && (
        <div style={{ color: "#ff4444", fontSize: isPage ? "0.85rem" : "0.75rem" }}>
          {displayError}
        </div>
      )}
    </>
  );
}
