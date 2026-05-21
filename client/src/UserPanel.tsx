import { useEffect, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import VerificationForm from "./VerificationForm";
import { FONT_FAMILY, CYAN, hueToColor } from "./constants";
import { useDbChange } from "./useDbChange";

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const sat = s / 100;
  const light = l / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const hp = (h % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hp >= 0 && hp < 1) {
    r1 = c;
    g1 = x;
  } else if (hp >= 1 && hp < 2) {
    r1 = x;
    g1 = c;
  } else if (hp >= 2 && hp < 3) {
    g1 = c;
    b1 = x;
  } else if (hp >= 3 && hp < 4) {
    g1 = x;
    b1 = c;
  } else if (hp >= 4 && hp < 5) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  const m = light - c / 2;
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

function rgbToHue(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  if (delta === 0) return 0;

  let hue = 0;
  if (max === rn) {
    hue = ((gn - bn) / delta) % 6;
  } else if (max === gn) {
    hue = (bn - rn) / delta + 2;
  } else {
    hue = (rn - gn) / delta + 4;
  }

  const deg = Math.round(hue * 60);
  return deg < 0 ? deg + 360 : deg;
}

export default function UserPanel({ conn, myIdentity, open, onClose }: { conn: DbConnection; myIdentity: string; open: boolean; onClose: () => void }) {
  const [step, setStep] = useState<"idle" | "verify">("idle");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");

  useDbChange([conn.db.player]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const playerEmail = player?.verified ?? false;
  const username = player?.username || "Guest";
  const displayName = username;
  const rgb = hslToRgb(player?.color ?? 0, 80, 60);

  const updateColorFromRgb = (next: { r: number; g: number; b: number }) => {
    const hue = rgbToHue(next.r, next.g, next.b);
    conn.reducers.setColor({ hue });
  };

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
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ color: "#99a", fontSize: "0.75rem" }}>Color</div>
            <div style={{
              width: 14,
              height: 14,
              borderRadius: "50%",
              background: hueToColor(player.color),
              flexShrink: 0,
            }} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "16px 1fr 28px", alignItems: "center", gap: 6 }}>
            <div style={{ color: "#ff6b6b", fontSize: "0.72rem", fontWeight: 700 }}>R</div>
            <input
              type="range"
              min={0}
              max={255}
              value={rgb.r}
              onChange={(e) => {
                updateColorFromRgb({ r: parseInt(e.target.value, 10), g: rgb.g, b: rgb.b });
              }}
              style={{
                width: "100%",
                cursor: "pointer",
                background: `linear-gradient(90deg, rgb(0 ${rgb.g} ${rgb.b}) 0%, rgb(255 ${rgb.g} ${rgb.b}) 100%)`,
                borderRadius: 999,
              }}
            />
            <div style={{ color: "#99a", fontSize: "0.72rem", textAlign: "right" }}>{rgb.r}</div>

            <div style={{ color: "#6bff9a", fontSize: "0.72rem", fontWeight: 700 }}>G</div>
            <input
              type="range"
              min={0}
              max={255}
              value={rgb.g}
              onChange={(e) => {
                updateColorFromRgb({ r: rgb.r, g: parseInt(e.target.value, 10), b: rgb.b });
              }}
              style={{
                width: "100%",
                cursor: "pointer",
                background: `linear-gradient(90deg, rgb(${rgb.r} 0 ${rgb.b}) 0%, rgb(${rgb.r} 255 ${rgb.b}) 100%)`,
                borderRadius: 999,
              }}
            />
            <div style={{ color: "#99a", fontSize: "0.72rem", textAlign: "right" }}>{rgb.g}</div>

            <div style={{ color: "#6bb5ff", fontSize: "0.72rem", fontWeight: 700 }}>B</div>
            <input
              type="range"
              min={0}
              max={255}
              value={rgb.b}
              onChange={(e) => {
                updateColorFromRgb({ r: rgb.r, g: rgb.g, b: parseInt(e.target.value, 10) });
              }}
              style={{
                width: "100%",
                cursor: "pointer",
                background: `linear-gradient(90deg, rgb(${rgb.r} ${rgb.g} 0) 0%, rgb(${rgb.r} ${rgb.g} 255) 100%)`,
                borderRadius: 999,
              }}
            />
            <div style={{ color: "#99a", fontSize: "0.72rem", textAlign: "right" }}>{rgb.b}</div>
          </div>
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
    </SidePanel>
  );
}
