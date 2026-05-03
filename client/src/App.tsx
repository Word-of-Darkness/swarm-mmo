import { useEffect, useState, useRef } from "react";
import { connect, onConnected, hasToken, getConnectedIdentity } from "./db";
import { DbConnection } from "./generated";
import GameCanvas, { type GameCanvasHandle } from "./GameCanvas";

type Screen = "landing" | "login" | "game";

async function sendVerificationEmail(email: string, token: string): Promise<void> {
  const res = await fetch("/api/send-verification-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, token }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed to send email");
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("landing");
  const [conn, setConn] = useState<DbConnection | null>(null);
  const [myIdentity, setMyIdentity] = useState<string>("");
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const connectingRef = useRef(false);
  const gameRef = useRef<GameCanvasHandle>(null);

  const doConnect = (cb?: () => void) => {
    if (connectingRef.current) return;
    connectingRef.current = true;

    connect();
    onConnected((c) => {
      setConn(c);
      const id = getConnectedIdentity();
      setMyIdentity(id);
      if (cb) cb();
    });
  };

  // Auto-reconnect if we have a saved token
  useEffect(() => {
    if (hasToken()) {
      doConnect(() => setScreen("game"));
    }
  }, []);

  const handlePlay = () => {
    doConnect(() => setScreen("game"));
  };

  const handleLogin = () => {
    doConnect(() => setScreen("login"));
  };

  if (screen === "landing") {
    return <LandingScreen onPlay={handlePlay} onLogin={handleLogin} />;
  }

  if (screen === "login" && conn) {
    return <LoginScreen conn={conn} onDone={() => setScreen("game")} />;
  }

  if (!conn) return null;

  return (
    <div style={{ position: "relative", width: "100vw", height: "100vh" }}>
      <GameCanvas ref={gameRef} conn={conn} myIdentity={myIdentity} />
      <TopBar
        conn={conn}
        myIdentity={myIdentity}
        onFocusPlayer={() => gameRef.current?.focusPlayer()}
        onToggleLeaderboard={() => setShowLeaderboard((v) => !v)}
        onToggleHelp={() => setShowHelp((v) => !v)}
      />
      {showLeaderboard && (
        <Leaderboard conn={conn} myIdentity={myIdentity} onClose={() => setShowLeaderboard(false)} />
      )}
      {showHelp && <HelpPanel onClose={() => setShowHelp(false)} />}
    </div>
  );
}

function LandingScreen({ onPlay, onLogin }: { onPlay: () => void; onLogin: () => void }) {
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
        fontFamily: "'Helvetica Neue', sans-serif",
        overflow: "hidden",
      }}
    >
      <h1
        style={{
          fontSize: "clamp(2.5rem, 8vw, 6rem)",
          fontWeight: 900,
          color: "#00e5ff",
          textShadow: "0 0 40px rgba(0,229,255,0.5), 0 0 80px rgba(0,229,255,0.2)",
          letterSpacing: "0.2em",
          marginBottom: 40,
          userSelect: "none",
        }}
      >
        SWARM
      </h1>
      <button
        onClick={onPlay}
        style={{
          fontSize: "1.5rem",
          fontFamily: "'Helvetica Neue', sans-serif",
          fontWeight: "bold",
          padding: "16px 48px",
          background: "transparent",
          color: "#00e5ff",
          border: "2px solid #00e5ff",
          borderRadius: 8,
          cursor: "pointer",
          letterSpacing: "0.15em",
          transition: "all 0.2s",
        }}
        onMouseOver={(e) => {
          e.currentTarget.style.background = "#00e5ff";
          e.currentTarget.style.color = "#000";
        }}
        onMouseOut={(e) => {
          e.currentTarget.style.background = "transparent";
          e.currentTarget.style.color = "#00e5ff";
        }}
      >
        PLAY
      </button>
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
        onMouseOver={(e) => (e.currentTarget.style.color = "#00e5ff")}
        onMouseOut={(e) => (e.currentTarget.style.color = "#667")}
      >
        Login
      </a>
    </div>
  );
}

function LoginScreen({ conn, onDone }: { conn: DbConnection; onDone: () => void }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const handleRequestLink = async () => {
    if (!email.includes("@")) {
      setError("Enter a valid email");
      return;
    }
    setSending(true);
    setError("");
    try {
      await sendVerificationEmail(email, localStorage.getItem("spacetimedb_token") || "");
      setStep("code");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  };

  const handleVerify = () => {
    if (code.length !== 6) {
      setError("Enter the 6-digit code");
      return;
    }
    setSending(true);
    setError("");
    conn.reducers.verifyMagicLink({ code });
    setTimeout(() => {
      setSending(false);
      onDone();
    }, 500);
  };

  const inputStyle: React.CSSProperties = {
    fontSize: "1.2rem",
    fontFamily: "'Helvetica Neue', sans-serif",
    padding: "12px 16px",
    background: "transparent",
    color: "#fff",
    border: "1px solid #334",
    borderRadius: 6,
    outline: "none",
    width: "min(260px, 80vw)",
    textAlign: "center",
  };

  const btnStyle: React.CSSProperties = {
    fontSize: "1rem",
    fontFamily: "'Helvetica Neue', sans-serif",
    fontWeight: "bold",
    padding: "10px 32px",
    background: "transparent",
    color: "#00e5ff",
    border: "1px solid #00e5ff",
    borderRadius: 6,
    cursor: "pointer",
    letterSpacing: "0.1em",
  };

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
        fontFamily: "'Helvetica Neue', sans-serif",
        gap: 16,
      }}
    >
      {step === "email" ? (
        <>
          <div style={{ color: "#99a", fontSize: "0.9rem", marginBottom: 8 }}>
            Enter your email to log in
          </div>
          <input
            type="email"
            placeholder="email@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleRequestLink()}
            style={inputStyle}
            autoFocus
          />
          <button onClick={handleRequestLink} disabled={sending} style={btnStyle}>
            {sending ? "Sending…" : "Send Code"}
          </button>
        </>
      ) : (
        <>
          <div style={{ color: "#99a", fontSize: "0.9rem", marginBottom: 8 }}>
            Check your email for a 6-digit code
          </div>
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
        </>
      )}
      {error && <div style={{ color: "#ff4444", fontSize: "0.85rem" }}>{error}</div>}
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

function UserMenu({ conn, myIdentity }: { conn: DbConnection; myIdentity: string }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"idle" | "email" | "code">("idle");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [, forceUpdate] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);

  // Re-render when player table changes (email verified, username set, etc.)
  useEffect(() => {
    const onPlayerChange = () => forceUpdate((n) => n + 1);
    conn.db.player.onInsert(onPlayerChange);
    conn.db.player.onUpdate(onPlayerChange);
    conn.db.player.onDelete(onPlayerChange);
  }, [conn]);

  // Find player by iterating (Identity objects can't be found by hex string)
  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const playerEmail = player?.verified ?? false;
  const username = player?.username || "Guest";
  const displayName = username;

  // Reset step when email becomes linked (e.g. after verification)
  useEffect(() => {
    if (playerEmail && (step === "code" || step === "email")) {
      setStep("idle");
      setError("");
    }
  }, [playerEmail, step]);

  // Close menu on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const handleRequestLink = async () => {
    if (!email.includes("@")) {
      setError("Enter a valid email");
      return;
    }
    setSending(true);
    setError("");
    try {
      await sendVerificationEmail(email, localStorage.getItem("spacetimedb_token") || "");
      setStep("code");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  };

  const handleVerify = () => {
    if (code.length !== 6) {
      setError("Enter the 6-digit code");
      return;
    }
    setSending(true);
    setError("");
    conn.reducers.verifyMagicLink({ code });
    // The onUpdate listener will detect the email change and reset the step
    setTimeout(() => {
      setSending(false);
      // For email change (already verified), reset step manually
      if (playerEmail) {
        setStep("idle");
        setCode("");
        setEmail("");
      }
    }, 500);
  };

  const handleSaveName = () => {
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed.length > 24) {
      setError("Username must be 1–24 characters");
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
    fontFamily: "'Helvetica Neue', sans-serif",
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
    fontFamily: "'Helvetica Neue', sans-serif",
    fontWeight: "bold",
    padding: "7px 16px",
    background: "transparent",
    color: "#00e5ff",
    border: "1px solid #00e5ff",
    borderRadius: 4,
    cursor: "pointer",
    letterSpacing: "0.05em",
    width: "100%",
  };

  return (
    <div ref={menuRef} style={{ position: "relative" }}>
      {/* User icon button */}
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          width: 44,
          height: 44,
          borderRadius: "50%",
          background: open ? "#00e5ff" : "rgba(255,255,255,0.08)",
          border: "1px solid rgba(255,255,255,0.15)",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "background 0.15s",
        }}
        title="User menu"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke={open ? "#000" : "#ccc"}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      </button>

      {/* Dropdown */}
      {open && (
        <div
          style={{
            position: "absolute",
            top: 52,
            right: 0,
            width: "min(240px, calc(100vw - 24px))",
            background: "#13131d",
            border: "1px solid #222",
            borderRadius: 8,
            padding: 16,
            display: "flex",
            flexDirection: "column",
            gap: 10,
            fontFamily: "'Helvetica Neue', sans-serif",
            boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
          }}
        >
          <div style={{ color: "#99a", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.1em" }}>
            {playerEmail ? "Account" : "Guest"}
          </div>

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
                {sending ? "…" : "✓"}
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

          {playerEmail && step === "idle" && (
            <>
              <div style={{ color: "#667", fontSize: "0.8rem" }}>Verified</div>
              <button
                onClick={() => setStep("email")}
                style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
              >
                Change Email
              </button>
            </>
          )}

          {playerEmail && step === "email" && (
            <>
              <input
                type="email"
                placeholder="new-email@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleRequestLink()}
                style={inputStyle}
                autoFocus
              />
              <button onClick={handleRequestLink} disabled={sending} style={btnStyle}>
                {sending ? "Sending…" : "Send Code"}
              </button>
              <button
                onClick={() => { setStep("idle"); setError(""); }}
                style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
              >
                Cancel
              </button>
            </>
          )}

          {playerEmail && step === "code" && (
            <>
              <div style={{ color: "#667", fontSize: "0.75rem" }}>Check your email for a 6-digit code</div>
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
                onClick={() => { setStep("idle"); setError(""); }}
                style={{ ...btnStyle, color: "#667", borderColor: "#334" }}
              >
                Cancel
              </button>
            </>
          )}

          {!playerEmail && step === "idle" && (
            <button
              onClick={() => setStep("email")}
              style={btnStyle}
            >
              Link Email
            </button>
          )}

          {!playerEmail && step === "email" && (
            <>
              <input
                type="email"
                placeholder="email@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleRequestLink()}
                style={inputStyle}
                autoFocus
              />
              <button onClick={handleRequestLink} disabled={sending} style={btnStyle}>
                {sending ? "Sending…" : "Send Code"}
              </button>
            </>
          )}

          {!playerEmail && step === "code" && (
            <>
              <div style={{ color: "#667", fontSize: "0.75rem" }}>Check your email for a 6-digit code</div>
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
            </>
          )}

          {error && <div style={{ color: "#ff4444", fontSize: "0.75rem" }}>{error}</div>}

          <button
            onClick={() => {
              localStorage.removeItem("spacetimedb_token");
              window.location.reload();
            }}
            style={{
              fontSize: "0.75rem",
              fontFamily: "'Helvetica Neue', sans-serif",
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
        </div>
      )}
    </div>
  );
}

const iconBtnStyle: React.CSSProperties = {
  width: 44,
  height: 44,
  borderRadius: "50%",
  background: "rgba(255,255,255,0.08)",
  border: "1px solid rgba(255,255,255,0.15)",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "background 0.15s",
};

function HelpPanel({ onClose }: { onClose: () => void }) {
  return (
    <div
      style={{
        position: "absolute",
        top: 60,
        right: 12,
        width: "min(320px, calc(100vw - 24px))",
        maxHeight: "calc(100vh - 80px)",
        overflowY: "auto",
        background: "#13131d",
        border: "1px solid #222",
        borderRadius: 8,
        padding: 16,
        fontFamily: "'Helvetica Neue', sans-serif",
        boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
        zIndex: 1001,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ color: "#99a", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.1em" }}>
          How to Play
        </div>
        <button
          onClick={onClose}
          style={{ background: "none", border: "none", color: "#667", cursor: "pointer", fontSize: "1rem", padding: 0, lineHeight: 1 }}
        >
          ✕
        </button>
      </div>

      <Section title="Goal">
        Conquer planets by sending probe swarms. Grow your empire, climb the leaderboard.
      </Section>

      <Section title="Planets">
        Owned planets produce <b>1 probe/min</b>. Capacity = level × 10. Click a planet to see info or upgrade it (costs next-level capacity in probes). Max level 10.
      </Section>

      <Section title="Attacking">
        Drag from your planet to a target and release to open a probe slider. Swarms lose <b>1 probe per grid unit</b> traveled. If probes hit 0, the swarm is destroyed.
      </Section>

      <Section title="Capture">
        Enemy/neutral probes are subtracted. If the count drops below 0, you capture the planet with the remainder.
      </Section>

      <Section title="Controls">
        <KeyRow k="Drag planet" desc="Launch swarm" />
        <KeyRow k="Hold 1–9 + drag" desc="Quick-send 10%–90%" />
        <KeyRow k="Hold 0 + drag" desc="Quick-send 100%" />
        <KeyRow k="Click own planet" desc="Planet info / upgrade" />
        <KeyRow k="WASD / Arrows" desc="Pan camera" />
        <KeyRow k="Scroll / +/−" desc="Zoom in/out" />
        <KeyRow k="Drag empty space" desc="Pan camera" />
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ color: "#00e5ff", fontSize: "0.8rem", fontWeight: 600, marginBottom: 4 }}>{title}</div>
      <div style={{ color: "#99a", fontSize: "0.78rem", lineHeight: 1.5 }}>{children}</div>
    </div>
  );
}

function KeyRow({ k, desc }: { k: string; desc: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
      <span style={{ color: "#667", fontSize: "0.75rem", fontFamily: "monospace", whiteSpace: "nowrap" }}>{k}</span>
      <span style={{ color: "#99a", fontSize: "0.75rem", textAlign: "right" }}>{desc}</span>
    </div>
  );
}

function TopBar({
  conn,
  myIdentity,
  onFocusPlayer,
  onToggleLeaderboard,
  onToggleHelp,
}: {
  conn: DbConnection;
  myIdentity: string;
  onFocusPlayer: () => void;
  onToggleLeaderboard: () => void;
  onToggleHelp: () => void;
}) {
  return (
    <div style={{ position: "absolute", top: 12, right: 12, zIndex: 1000, display: "flex", gap: 8, alignItems: "flex-start" }}>
      {/* Help */}
      <button onClick={onToggleHelp} style={iconBtnStyle} title="How to play">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </button>

      {/* Focus player */}
      <button onClick={onFocusPlayer} style={iconBtnStyle} title="Focus player">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <line x1="12" y1="2" x2="12" y2="6" />
          <line x1="12" y1="18" x2="12" y2="22" />
          <line x1="2" y1="12" x2="6" y2="12" />
          <line x1="18" y1="12" x2="22" y2="12" />
        </svg>
      </button>

      {/* Leaderboard */}
      <button onClick={onToggleLeaderboard} style={iconBtnStyle} title="Leaderboard">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="14" width="4" height="7" rx="1" />
          <rect x="10" y="8" width="4" height="13" rx="1" />
          <rect x="16" y="3" width="4" height="18" rx="1" />
        </svg>
      </button>

      {/* User menu */}
      <UserMenu conn={conn} myIdentity={myIdentity} />
    </div>
  );
}

const PAGE_SIZE = 20;

function Leaderboard({
  conn,
  myIdentity,
  onClose,
}: {
  conn: DbConnection;
  myIdentity: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState(0);
  const [, forceUpdate] = useState(0);

  // Re-render when planet data changes (probe counts)
  useEffect(() => {
    const onChange = () => forceUpdate((n) => n + 1);
    conn.db.leaderboard.onInsert(onChange);
    conn.db.leaderboard.onUpdate(onChange);
    conn.db.leaderboard.onDelete(onChange);
    conn.db.player.onInsert(onChange);
    conn.db.player.onUpdate(onChange);
    conn.db.player.onDelete(onChange);
  }, [conn]);

  // Build sorted leaderboard from server-side leaderboard table
  const leaderboardMap = new Map<string, number>();
  for (const entry of conn.db.leaderboard.iter()) {
    leaderboardMap.set(entry.identity.toHexString(), entry.totalProbes);
  }

  const players = [...conn.db.player.iter()]
    .filter((p) => !p.eliminated)
    .map((p) => ({
      identity: p.identity.toHexString(),
      username: p.username || "Guest",
      probes: leaderboardMap.get(p.identity.toHexString()) || 0,
    }))
    .sort((a, b) => b.probes - a.probes);

  const totalPages = Math.max(1, Math.ceil(players.length / PAGE_SIZE));
  const clamped = Math.min(page, totalPages - 1);
  const pageSlice = players.slice(clamped * PAGE_SIZE, (clamped + 1) * PAGE_SIZE);

  return (
    <div
      style={{
        position: "absolute",
        top: 60,
        right: 12,
        width: "min(280px, calc(100vw - 24px))",
        maxHeight: "calc(100vh - 80px)",
        background: "#13131d",
        border: "1px solid #222",
        borderRadius: 8,
        padding: 16,
        fontFamily: "'Helvetica Neue', sans-serif",
        boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
        zIndex: 1001,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ color: "#99a", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.1em" }}>
          Leaderboard
        </div>
        <button
          onClick={onClose}
          style={{
            background: "none",
            border: "none",
            color: "#667",
            cursor: "pointer",
            fontSize: "1rem",
            padding: 0,
            lineHeight: 1,
          }}
        >
          ✕
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {pageSlice.map((p, i) => {
          const rank = clamped * PAGE_SIZE + i + 1;
          const isMe = p.identity === myIdentity;
          return (
            <div
              key={p.identity}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "5px 8px",
                borderRadius: 4,
                background: isMe ? "rgba(0,229,255,0.08)" : "transparent",
                fontSize: "0.82rem",
              }}
            >
              <div style={{ display: "flex", gap: 8, alignItems: "center", minWidth: 0 }}>
                <span style={{ color: "#556", width: 24, textAlign: "right", flexShrink: 0 }}>
                  {rank}
                </span>
                <span
                  style={{
                    color: isMe ? "#00e5ff" : "#fff",
                    fontWeight: isMe ? 600 : 400,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {p.username}
                </span>
              </div>
              <span style={{ color: "#99a", flexShrink: 0, marginLeft: 8 }}>
                {p.probes.toLocaleString()}
              </span>
            </div>
          );
        })}
        {players.length === 0 && (
          <div style={{ color: "#556", fontSize: "0.8rem", textAlign: "center", padding: 12 }}>
            No players yet
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div style={{ display: "flex", justifyContent: "center", gap: 12, alignItems: "center", marginTop: 4 }}>
          <button
            onClick={() => setPage(Math.max(0, clamped - 1))}
            disabled={clamped === 0}
            style={{
              background: "none",
              border: "none",
              color: clamped === 0 ? "#333" : "#00e5ff",
              cursor: clamped === 0 ? "default" : "pointer",
              fontSize: "0.85rem",
              fontWeight: "bold",
            }}
          >
            ‹
          </button>
          <span style={{ color: "#667", fontSize: "0.75rem" }}>
            {clamped + 1} / {totalPages}
          </span>
          <button
            onClick={() => setPage(Math.min(totalPages - 1, clamped + 1))}
            disabled={clamped >= totalPages - 1}
            style={{
              background: "none",
              border: "none",
              color: clamped >= totalPages - 1 ? "#333" : "#00e5ff",
              cursor: clamped >= totalPages - 1 ? "default" : "pointer",
              fontSize: "0.85rem",
              fontWeight: "bold",
            }}
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}
