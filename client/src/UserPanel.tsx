import { useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import ConfirmDialog from "./ConfirmDialog";
import VerificationForm from "./VerificationForm";
import { FONT_FAMILY, CYAN } from "./constants";
import { useDbChange } from "./useDbChange";

// Must mirror server UPGRADE_RESET_COST_CREDITS.
const UPGRADE_RESET_COST = 500;

export default function UserPanel({ conn, myIdentity, open, onClose, onOpenCosmetics, onRestart }: { conn: DbConnection; myIdentity: string; open: boolean; onClose: () => void; onOpenCosmetics: () => void; onRestart: () => void }) {
  const [step, setStep] = useState<"idle" | "verify">("idle");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [restartConfirm, setRestartConfirm] = useState(false);
  const [restartInput, setRestartInput] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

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

      {/* Cosmetics live in their own panel (color + skins + credit packs). */}
      {player && step === "idle" && (
        <button onClick={onOpenCosmetics} style={{ ...btnStyle, marginTop: 8 }}>
          Customize — Skins &amp; Color
        </button>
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
        const upgradeDefs = [
          { type: 0, name: "Velocity", level: velLevel, desc: `${(1 + 0.01 * velLevel).toFixed(2)}x swarm speed`, next: `${(1 + 0.01 * (velLevel + 1)).toFixed(2)}x` },
          { type: 1, name: "Construction", level: conLevel, desc: `${(1 + 0.01 * conLevel).toFixed(2)}x production rate`, next: `${(1 + 0.01 * (conLevel + 1)).toFixed(2)}x` },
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
            {(() => {
              const anyLevel = velLevel > 0 || conLevel > 0;
              if (!anyLevel) return null;
              const refund = upgradeDefs.reduce(
                (sum, u) => sum + 100 * u.level * (u.level + 1) / 2,
                0
              );
              const canAfford = Number(player.credits) >= UPGRADE_RESET_COST;
              return (
                <button
                  onClick={() => { if (canAfford) setConfirmReset(true); }}
                  disabled={!canAfford}
                  style={{
                    marginTop: 8,
                    width: "100%",
                    fontSize: "0.72rem",
                    fontFamily: FONT_FAMILY,
                    padding: "6px 0",
                    background: "transparent",
                    color: canAfford ? "#ffd700" : "#556",
                    border: `1px solid ${canAfford ? "#ffd700" : "#333"}`,
                    borderRadius: 4,
                    cursor: canAfford ? "pointer" : "default",
                  }}
                  title={`Refunds ${refund.toLocaleString()} energy`}
                >
                  Reset all upgrades — {UPGRADE_RESET_COST} credits
                </button>
              );
            })()}
            <ConfirmDialog
              open={confirmReset}
              title="Reset all upgrades"
              detail={`Spend ${UPGRADE_RESET_COST} credits to reset every upgrade to level 0 and refund ${upgradeDefs.reduce((s, u) => s + 100 * u.level * (u.level + 1) / 2, 0).toLocaleString()} energy.`}
              onConfirm={() => { conn.reducers.resetPlayerTech({}); setConfirmReset(false); }}
              onCancel={() => setConfirmReset(false)}
            />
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
                onRestart();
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
                  onRestart();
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
