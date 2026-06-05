import { useEffect, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import VerificationForm from "./VerificationForm";
import { FONT_FAMILY, CYAN } from "./constants";
import { ANIMATIONS } from "./animations";
import { useDbChange } from "./useDbChange";

// Number of active premium subscriptions needed to fully cover server costs.
const REQUIRED_SUBS = 10;

export default function UserPanel({ conn, myIdentity, open, onClose }: { conn: DbConnection; myIdentity: string; open: boolean; onClose: () => void }) {
  const [step, setStep] = useState<"idle" | "verify">("idle");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [restartConfirm, setRestartConfirm] = useState(false);
  const [restartInput, setRestartInput] = useState("");
  const [subCount, setSubCount] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch("/api/active-subscriptions")
      .then((r) => r.json())
      .then((d) => setSubCount(d.count))
      .catch(() => {});
  }, [open]);

  useDbChange([conn.db.player, conn.db.player_upgrade]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const playerEmail = player?.verified ?? false;
  const username = player?.username || "Guest";
  const displayName = username;

  // Adjust state during render when the verified-email status changes — the
  // documented alternative to syncing derived state in an effect.
  const [prevPlayerEmail, setPrevPlayerEmail] = useState(playerEmail);
  if (playerEmail !== prevPlayerEmail) {
    setPrevPlayerEmail(playerEmail);
    if (playerEmail && step === "verify") {
      setStep("idle");
      setError("");
    }
  }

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

      {/* Animation picker (premium-only) */}
      {player && step === "idle" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8, opacity: player.premium ? 1 : 0.5 }}>
          <div style={{ color: "#99a", fontSize: "0.75rem" }}>Animation</div>
          <select
            value={player.animation}
            disabled={!player.premium}
            onChange={(e) => {
              if (!player.premium) return;
              conn.reducers.setAnimation({ animation: parseInt(e.target.value, 10) });
            }}
            style={{
              ...inputStyle,
              cursor: player.premium ? "pointer" : "default",
            }}
            aria-label="Entity animation"
          >
            {ANIMATIONS.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
          {!player.premium && (
            <div style={{ color: "#99a", fontSize: "0.7rem" }}>
              Animations are a premium feature
            </div>
          )}
        </div>
      )}

      {/* Tech tree: spend energy on individual upgrades */}
      {player && step === "idle" && (() => {
        const upgrades = [...conn.db.player_upgrade.iter()].filter(
          (u) => u.playerId.toHexString() === myIdentity
        );
        const getLevel = (type: number) =>
          upgrades.find((u) => u.upgradeType === type)?.level ?? 0;
        const velLevel = getLevel(0);
        const conLevel = getLevel(1);
        const capLevel = getLevel(2);
        const upgradeDefs = [
          { type: 0, name: "Velocity", level: velLevel, desc: `${(1 + 0.01 * velLevel).toFixed(2)}x swarm speed`, next: `${(1 + 0.01 * (velLevel + 1)).toFixed(2)}x` },
          { type: 1, name: "Construction", level: conLevel, desc: `${(1 + 0.01 * conLevel).toFixed(2)}x production rate`, next: `${(1 + 0.01 * (conLevel + 1)).toFixed(2)}x` },
          { type: 2, name: "Capacity", level: capLevel, desc: `${(1 + 0.01 * capLevel).toFixed(2)}x probe storage`, next: `${(1 + 0.01 * (capLevel + 1)).toFixed(2)}x` },
        ];
        return (
          <div style={{ marginTop: 8 }}>
            <div style={{ color: "#99a", fontSize: "0.75rem", fontWeight: 600, marginBottom: 6 }}>
              TECH TREE — Energy: {Number(player.energy).toLocaleString()}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {upgradeDefs.map((u) => {
                const cost = 100 * (u.level + 1);
                const canAfford = Number(player.energy) >= cost;
                const atMax = u.level >= 100;
                return (
                  <div
                    key={u.type}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "6px 8px",
                      background: "rgba(0,229,255,0.04)",
                      borderRadius: 4,
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ color: "#fff", fontSize: "0.8rem", fontWeight: 600 }}>
                        {u.name} <span style={{ color: "#99a", fontWeight: 400 }}>Lv {u.level}</span>
                      </div>
                      <div style={{ color: "#77a", fontSize: "0.7rem" }}>
                        {u.desc}
                        {!atMax && <span style={{ color: "#556" }}>{" -> "}{u.next}</span>}
                      </div>
                    </div>
                    {!atMax && (
                      <button
                        onClick={() => conn.reducers.upgradePlayerTech({ upgradeType: u.type })}
                        disabled={!canAfford}
                        style={{
                          fontSize: "0.65rem",
                          fontFamily: FONT_FAMILY,
                          padding: "3px 8px",
                          background: canAfford ? "rgba(0,229,255,0.15)" : "transparent",
                          color: canAfford ? CYAN : "#555",
                          border: `1px solid ${canAfford ? CYAN : "#333"}`,
                          borderRadius: 3,
                          cursor: canAfford ? "pointer" : "default",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {cost}
                      </button>
                    )}
                    {atMax && (
                      <span style={{ color: "#ffd700", fontSize: "0.65rem" }}>MAX</span>
                    )}
                  </div>
                );
              })}
            </div>
            <div style={{ color: "#556", fontSize: "0.65rem", marginTop: 4 }}>
              Earn energy from suns. Upgrades apply to your planets near friendly suns only.
            </div>
          </div>
        );
      })()}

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
          {subCount !== null && subCount < REQUIRED_SUBS && (
            <div style={{ marginTop: 8, fontSize: "0.72rem", color: "#99a", lineHeight: 1.4 }}>
              Help cover the server costs by subscribing to premium — {subCount}/{REQUIRED_SUBS} subscriptions to fully cover the costs.
            </div>
          )}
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
