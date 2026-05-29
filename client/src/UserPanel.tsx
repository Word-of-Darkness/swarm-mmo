import { useEffect, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import VerificationForm from "./VerificationForm";
import { FONT_FAMILY, CYAN } from "./constants";
import { useDbChange } from "./useDbChange";

export default function UserPanel({ conn, myIdentity, open, onClose }: { conn: DbConnection; myIdentity: string; open: boolean; onClose: () => void }) {
  const [step, setStep] = useState<"idle" | "verify">("idle");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [restartConfirm, setRestartConfirm] = useState(false);
  const [restartInput, setRestartInput] = useState("");

  useDbChange([conn.db.player]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const playerEmail = player?.verified ?? false;
  const username = player?.username || "Guest";
  const displayName = username;

  const [prevPlayerEmail, setPrevPlayerEmail] = useState(playerEmail);
  useEffect(() => {
    if (playerEmail !== prevPlayerEmail) {
      setPrevPlayerEmail(playerEmail);
      if (playerEmail && step === "verify") {
        setStep("idle");
        setError("");
      }
    }
  }, [playerEmail, prevPlayerEmail, step]);

  const handleSaveName = () => {
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed.length > 24) {
      setError("Username must be 1-24 characters");
      return;
    }
    setSending(true);
    setError("");
    conn.reducers.setUsername({ username: trimmed });
    setTimeout(() => {
      setSending(false);
      setEditingName(false);
      setError("");
    }, 500);
  };

  const inputStyle: React.CSSProperties = {
    fontSize: "0.85rem",
    fontFamily: FONT_FAMILY,
    padding: "8px 10px",
    background: "#111118",
    color: "#fff",
    border: "1px solid #334",
    borderRadius: 4,
    outline: "none",
    width: "100%",
    boxSizing: "border-box",
  };

  const btnStyle: React.CSSProperties = {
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

  return (
    <SidePanel title={playerEmail ? "Account" : "Guest"} open={open} onClose={onClose}>
      {/* Username display with inline edit (registered only) */}
      {playerEmail && editingName ? (
        <div style={{ display: "flex", gap: 6 }}>
          <input
            type="text"
            placeholder="username"
            maxLength={24}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSaveName();
              if (e.key === "Escape") { setEditingName(false); setError(""); }
            }}
            style={inputStyle}
            autoFocus
          />
          <button
            onClick={handleSaveName}
            disabled={sending}
            style={{ ...btnStyle, width: "auto", padding: "7px 12px", flexShrink: 0 }}
          >
            {sending ? "..." : "OK"}
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div style={{ color: "#fff", fontSize: "0.9rem", fontWeight: 600 }}>{displayName}</div>
          {playerEmail && (
            <button
              onClick={() => { setNameInput(username); setEditingName(true); setError(""); }}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: 2,
                display: "flex",
                alignItems: "center",
              }}
              title="Edit username"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#667" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                <path d="m15 5 4 4" />
              </svg>
            </button>
          )}
        </div>
      )}

      {/* Color picker */}
      {player && step === "idle" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
          <div style={{ color: "#99a", fontSize: "0.75rem" }}>Color</div>

          <input
            type="range"
            min={0}
            max={359}
            value={player.color}
            onChange={(e) => {
              conn.reducers.setColor({ hue: parseInt(e.target.value, 10) });
            }}
            style={{
              width: "100%",
              cursor: "pointer",
              borderRadius: 999,
              background: "linear-gradient(90deg, hsl(0, 100%, 50%) 0%, hsl(60, 100%, 50%) 16.6%, hsl(120, 100%, 50%) 33.3%, hsl(180, 100%, 50%) 50%, hsl(240, 100%, 50%) 66.6%, hsl(300, 100%, 50%) 83.3%, hsl(360, 100%, 50%) 100%)",
              WebkitAppearance: "none",
              appearance: "none",
              height: 12,
            }}
            aria-label="Color hue"
          />
        </div>
      )}

      {playerEmail && step === "idle" && (
        <>
          <div style={{ color: "#667", fontSize: "0.8rem" }}>Verified</div>
          <button
            onClick={() => setStep("verify")}
            style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
          >
            {playerEmail ? "Change Email" : "Link Email"}
          </button>
        </>
      )}

      {!playerEmail && step === "idle" && (
        <>
          <div style={{
            background: "rgba(255, 153, 0, 0.1)",
            border: "1px solid rgba(255, 153, 0, 0.3)",
            borderRadius: 6,
            padding: "10px 12px",
            fontSize: "0.78rem",
            color: "#cc8800",
            lineHeight: 1.4,
          }}>
            Guest accounts are not permanent. You may lose access after a while. Link an email to keep your account.
          </div>
          <button
            onClick={() => setStep("verify")}
            style={btnStyle}
          >
            Link Email
          </button>
        </>
      )}

      {step === "verify" && (
        <VerificationForm
          variant="panel"
          emailPlaceholder={playerEmail ? "new-email@example.com" : "email@example.com"}
          onVerified={() => setStep("idle")}
          onCancel={playerEmail ? () => { setStep("idle"); setError(""); } : undefined}
          error={error}
          onErrorClear={() => setError("")}
        />
      )}

      {step === "idle" && error && <div style={{ color: "#ff4444", fontSize: "0.75rem" }}>{error}</div>}

      {playerEmail && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.78rem", color: "#99a", cursor: "pointer", marginTop: 8 }}>
          <input
            type="checkbox"
            checked={!player?.emailUnsubscribed}
            onChange={(e) => {
              conn.reducers.setEmailUnsubscribed({ identityHex: myIdentity, unsubscribed: !e.target.checked });
            }}
            style={{ accentColor: CYAN }}
          />
          Receive mail when a new round starts
        </label>
      )}

      {/* Premium subscription */}
      {player?.premium ? (
        <div style={{ marginTop: 12 }}>
          <div style={{ color: "#ffd700", fontSize: "0.8rem", fontWeight: "bold", marginBottom: 4 }}>
            PREMIUM
          </div>
          <button
            onClick={async () => {
              setSending(true);
              const token = localStorage.getItem("spacetimedb_token");
              const res = await fetch("/api/create-portal-session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token }),
              });
              const { url } = await res.json();
              if (url) window.location.href = url;
              setSending(false);
            }}
            disabled={sending}
            style={{ ...btnStyle, color: "#ffd700", borderColor: "#ffd700" }}
          >
            Manage Subscription
          </button>
        </div>
      ) : (
        <div style={{ marginTop: 12 }}>
          <button
            onClick={async () => {
              setSending(true);
              const token = localStorage.getItem("spacetimedb_token");
              const res = await fetch("/api/create-checkout-session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token }),
              });
              const { url } = await res.json();
              if (url) window.location.href = url;
              setSending(false);
            }}
            disabled={sending}
            style={{ ...btnStyle, color: "#ffd700", borderColor: "#ffd700" }}
          >
            Upgrade to Premium
          </button>
        </div>
      )}

      <button
        onClick={() => {
          localStorage.removeItem("spacetimedb_token");
          window.location.reload();
        }}
        style={{
          fontSize: "0.75rem",
          fontFamily: FONT_FAMILY,
          padding: "6px 0",
          background: "none",
          color: "#667",
          border: "none",
          cursor: "pointer",
          textAlign: "center",
          marginTop: 4,
        }}
        onMouseOver={(e) => (e.currentTarget.style.color = "#ff4444")}
        onMouseOut={(e) => (e.currentTarget.style.color = "#667")}
      >
        Log out
      </button>

      {!restartConfirm ? (
        <button
          onClick={() => setRestartConfirm(true)}
          style={{
            fontSize: "0.75rem",
            fontFamily: FONT_FAMILY,
            padding: "6px 0",
            background: "none",
            color: "#667",
            border: "none",
            cursor: "pointer",
            textAlign: "center",
            marginTop: 4,
          }}
          onMouseOver={(e) => (e.currentTarget.style.color = "#ff4444")}
          onMouseOut={(e) => (e.currentTarget.style.color = "#667")}
        >
          Restart
        </button>
      ) : (
        <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ color: "#ff4444", fontSize: "0.75rem" }}>
            This will eliminate you and restart on a fresh planet. Type "restart" to confirm.
          </div>
          <input
            type="text"
            placeholder='Type "restart"'
            value={restartInput}
            onChange={(e) => setRestartInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && restartInput === "restart") {
                conn.reducers.restartPlayer({});
                setRestartConfirm(false);
                setRestartInput("");
              }
              if (e.key === "Escape") {
                setRestartConfirm(false);
                setRestartInput("");
              }
            }}
            style={inputStyle}
            autoFocus
          />
          <div style={{ display: "flex", gap: 6 }}>
            <button
              onClick={() => {
                if (restartInput === "restart") {
                  conn.reducers.restartPlayer({});
                  setRestartConfirm(false);
                  setRestartInput("");
                }
              }}
              disabled={restartInput !== "restart"}
              style={{
                ...btnStyle,
                color: restartInput === "restart" ? "#ff4444" : "#444",
                borderColor: restartInput === "restart" ? "#ff4444" : "#334",
              }}
            >
              Confirm Restart
            </button>
            <button
              onClick={() => { setRestartConfirm(false); setRestartInput(""); }}
              style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </SidePanel>
  );
}
