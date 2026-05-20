import { useEffect, useState, useRef } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import VerificationForm from "./VerificationForm";
import { FONT_FAMILY, CYAN, hueToColor } from "./constants";
import { useDbChange } from "./useDbChange";

const HIBERNATION_MAX_MS = 43_200_000; // 12 hours
const HIBERNATION_MIN_ENTER_MS = 21_600_000; // 6 hours
const HIBERNATION_TOGGLE_COOLDOWN_MS = 21_600_000; // 6 hours

function computeHibernationEnergy(player: { hibernating: boolean; hibernationEnergyMs: bigint; hibernationEnergyUpdatedAt: { toMillis(): bigint } }): number {
  const now = Date.now();
  const updatedAt = Number(player.hibernationEnergyUpdatedAt.toMillis());
  const storedMs = Number(player.hibernationEnergyMs);
  const elapsed = Math.max(0, now - updatedAt);
  if (player.hibernating) {
    return Math.max(0, storedMs - elapsed);
  } else {
    return Math.min(HIBERNATION_MAX_MS, storedMs + elapsed);
  }
}

function formatDuration(ms: number): string {
  const totalMin = Math.floor(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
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

  // Tick for animated hibernation bar
  const [, setTick] = useState(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (open && player) {
      tickRef.current = setInterval(() => setTick((n) => n + 1), 1000);
    }
    return () => { if (tickRef.current) clearInterval(tickRef.current); };
  }, [open, player?.hibernating]);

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
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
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
          <input
            type="range"
            min={0}
            max={359}
            value={player.color}
            onChange={(e) => {
              conn.reducers.setColor({ hue: parseInt(e.target.value) });
            }}
            style={{
              width: "100%",
              accentColor: hueToColor(player.color),
              cursor: "pointer",
            }}
          />
        </div>
      )}

      {/* Hibernation controls */}
      {player && step === "idle" && (() => {
        const energy = computeHibernationEnergy(player);
        const pct = energy / HIBERNATION_MAX_MS;
        const now = Date.now();
        const lastToggle = Number(player.lastHibernationToggle.toMillis());
        const sinceLast = now - lastToggle;
        const cooldownReady = sinceLast >= HIBERNATION_TOGGLE_COOLDOWN_MS;
        const canEnter = !player.hibernating && cooldownReady && energy >= HIBERNATION_MIN_ENTER_MS;
        const canExit = player.hibernating && cooldownReady;
        const canToggle = player.hibernating ? canExit : canEnter;

        let disabledReason = "";
        if (!cooldownReady) {
          const remaining = HIBERNATION_TOGGLE_COOLDOWN_MS - sinceLast;
          disabledReason = `Wait ${formatDuration(remaining)} to toggle`;
        } else if (!player.hibernating && energy < HIBERNATION_MIN_ENTER_MS) {
          disabledReason = "Need at least 6h energy to enter";
        }

        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8, marginBottom: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ color: "#99a", fontSize: "0.75rem" }}>
                Hibernation {player.hibernating ? "(Active)" : ""}
              </div>
              <div style={{ color: "#667", fontSize: "0.7rem" }}>
                {formatDuration(energy)} / 12h
              </div>
            </div>
            <div style={{ color: "#667", fontSize: "0.68rem" }}>Shields your planets and pauses production while you are away.</div>
            {/* Bar */}
            <div style={{ position: "relative", height: 8, background: "#111118", borderRadius: 4, overflow: "hidden" }}>
              <div style={{
                position: "absolute",
                top: 0,
                left: 0,
                height: "100%",
                width: `${(pct * 100).toFixed(1)}%`,
                background: player.hibernating ? "#4488cc" : CYAN,
                borderRadius: 4,
                transition: "width 1s linear",
              }} />
              {/* 6h marker at 50% */}
              <div style={{
                position: "absolute",
                top: 0,
                left: "50%",
                width: 2,
                height: "100%",
                background: cooldownReady ? "#fff" : "#555",
                opacity: 0.7,
              }} />
            </div>
            {/* Toggle button */}
            <button
              onClick={() => { conn.reducers.toggleHibernation({}); }}
              disabled={!canToggle}
              style={{
                fontSize: "0.78rem",
                fontFamily: FONT_FAMILY,
                fontWeight: "bold",
                padding: "6px 12px",
                background: "transparent",
                color: canToggle ? (player.hibernating ? CYAN : "#4488cc") : "#444",
                border: `1px solid ${canToggle ? (player.hibernating ? CYAN : "#4488cc") : "#333"}`,
                borderRadius: 4,
                cursor: canToggle ? "pointer" : "not-allowed",
                letterSpacing: "0.05em",
                width: "100%",
              }}
            >
              {player.hibernating ? "Exit Hibernation" : "Enter Hibernation"}
            </button>
            {disabledReason && (
              <div style={{ color: "#667", fontSize: "0.68rem", textAlign: "center" }}>{disabledReason}</div>
            )}
          </div>
        );
      })()}

      {playerEmail && step === "idle" && (
        <>
          <div style={{ color: "#667", fontSize: "0.8rem" }}>Verified</div>
          {player?.premium ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ color: "#ffd700", fontSize: "0.8rem", fontWeight: 600 }}>Premium</div>
              <button
                onClick={async () => {
                  try {
                    const res = await fetch("/api/create-portal-session", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ token: localStorage.getItem("spacetimedb_token") }),
                    });
                    const data = await res.json();
                    if (data.url) window.location.href = data.url;
                    else setError(data.error || "Failed to open portal");
                  } catch { setError("Failed to open subscription portal"); }
                }}
                style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
              >
                Manage Subscription
              </button>
            </div>
          ) : (
            <button
              onClick={async () => {
                setSending(true);
                try {
                  const res = await fetch("/api/create-checkout-session", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ token: localStorage.getItem("spacetimedb_token") }),
                  });
                  const data = await res.json();
                  if (data.url) window.location.href = data.url;
                  else setError(data.error || "Failed to start checkout");
                } catch { setError("Failed to start checkout"); }
                finally { setSending(false); }
              }}
              disabled={sending}
              style={{ ...btnStyle, color: "#ffd700", borderColor: "#ffd700" }}
            >
              {sending ? "Loading..." : "Subscribe to Premium"}
            </button>
          )}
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
