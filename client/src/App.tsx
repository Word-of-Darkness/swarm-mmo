import { useEffect, useState, useRef } from "react";
import { connect, onConnected, onTokenInvalid, hasToken, getConnectedIdentity } from "./db";
import { DbConnection } from "./generated";
import GameCanvas, { type GameCanvasHandle } from "./GameCanvas";
import RoundButton from "./RoundButton";
import SidePanel from "./SidePanel";
import VerificationForm from "./VerificationForm";
import PlayerPanel from "./PlayerPanel";
import InstallPrompt from "./InstallPrompt";
import { isPushSupported, isPushEnabled, subscribeToPush, unsubscribeFromPush, initPushIfEnabled } from "./pushNotifications";
import { FONT_FAMILY, CYAN, LOG_TYPE_ATTACKED, LOG_TYPE_CONQUERED, LOG_TYPE_LOST, LOG_TYPE_ALLIANCE_REQUEST, LOG_TYPE_ALLIANCE_ACCEPTED, LOG_TYPE_ALLIANCE_REJECTED } from "./constants";

type Screen = "landing" | "login" | "game";
type ActivePopup = "help" | "leaderboard" | "logs" | "user" | "player" | null;

export default function App() {
  const [screen, setScreenRaw] = useState<Screen>(() => {
    const saved = sessionStorage.getItem("app_screen");
    if (saved === "login") return "login";
    return "landing";
  });
  const setScreen = (s: Screen) => {
    setScreenRaw(s);
    if (s === "login") {
      sessionStorage.setItem("app_screen", "login");
    } else {
      sessionStorage.removeItem("app_screen");
    }
  };
  const [conn, setConn] = useState<DbConnection | null>(null);
  const [myIdentity, setMyIdentity] = useState<string>("");
  const [activePopup, setActivePopup] = useState<ActivePopup>(null);
  const [viewedPlayerIdentity, setViewedPlayerIdentity] = useState<string | null>(null);
  const connectingRef = useRef(false);
  const gameRef = useRef<GameCanvasHandle>(null);

  const doConnect = (cb?: (c: DbConnection) => void) => {
    if (connectingRef.current) {
      // Already connected — invoke callback with existing connection
      if (conn) {
        if (cb) cb(conn);
      }
      return;
    }
    connectingRef.current = true;

    connect();
    onConnected((c) => {
      setConn(c);
      const id = getConnectedIdentity();
      setMyIdentity(id);
      initPushIfEnabled();
      if (cb) cb(c);
    });
  };

  // Check if the current identity has a player row in the local cache
  const hasPlayer = (c: DbConnection, identity: string): boolean => {
    return [...c.db.player.iter()].some(
      (p) => p.identity.toHexString() === identity && !p.eliminated
    );
  };

  // Auto-reconnect if we have a saved token
  useEffect(() => {
    onTokenInvalid(() => {
      setConn(null);
      setMyIdentity("");
      connectingRef.current = false;
      setScreen("landing");
    });
    if (hasToken()) {
      doConnect((c) => {
        const id = getConnectedIdentity();
        if (hasPlayer(c, id)) {
          setScreen("game");
        } else {
          setScreen("landing");
        }
      });
    }
  }, []);

  const handlePlay = () => {
    doConnect((c) => {
      const id = getConnectedIdentity();
      if (hasPlayer(c, id)) {
        setScreen("game");
        return;
      }
      // Wait for player row to appear before showing game
      const onPlayerInsert = (_ctx: unknown, player: { identity: { toHexString(): string }; eliminated: boolean }) => {
        if (player.identity.toHexString() === id && !player.eliminated) {
          c.db.player.removeOnInsert(onPlayerInsert);
          setScreen("game");
        }
      };
      c.db.player.onInsert(onPlayerInsert);
      c.reducers.playAsGuest({});
    });
  };

  const handleLogin = () => {
    doConnect(() => setScreen("login"));
  };

  if (screen === "landing") {
    return <LandingScreen onPlay={handlePlay} onLogin={handleLogin} />;
  }

  if (screen === "login") {
    return <LoginScreen onDone={() => {
      doConnect((c) => {
        const id = getConnectedIdentity();
        if (!hasPlayer(c, id)) {
          c.reducers.playAsGuest({});
        }
        setScreen("game");
      });
    }} />;
  }

  if (!conn) return null;

  const openPlayerPanel = (identity: string) => {
    setViewedPlayerIdentity(identity);
    setActivePopup("player");
  };

  return (
    <div style={{ position: "relative", width: "100vw", height: "100vh", overflow: "hidden" }}>
      <GameCanvas ref={gameRef} conn={conn} myIdentity={myIdentity} onPlayerSelect={openPlayerPanel} />
      <TopBar
        conn={conn}
        myIdentity={myIdentity}
        onFocusPlayer={() => gameRef.current?.focusPlayer()}
        activePopup={activePopup}
        setActivePopup={setActivePopup}
      />
      <HelpPanel open={activePopup === "help"} onClose={() => setActivePopup(null)} />
      <LeaderboardPanel conn={conn} myIdentity={myIdentity} open={activePopup === "leaderboard"} onClose={() => setActivePopup(null)} onFocusIdentity={openPlayerPanel} />
      <LogsPanel conn={conn} myIdentity={myIdentity} open={activePopup === "logs"} onClose={() => setActivePopup(null)} onFocusPlanet={(x, y) => { gameRef.current?.focusPlanet(x, y); setActivePopup(null); }} onViewPlayer={openPlayerPanel} />
      <UserPanel conn={conn} myIdentity={myIdentity} open={activePopup === "user"} onClose={() => setActivePopup(null)} />
      <PlayerPanel conn={conn} myIdentity={myIdentity} viewedIdentity={viewedPlayerIdentity} open={activePopup === "player"} onClose={() => setActivePopup(null)} onFocusMap={(id) => { gameRef.current?.focusIdentity(id); }} />
      <InstallPrompt />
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
      <button
        onClick={onPlay}
        style={{
          fontSize: "1.5rem",
          fontFamily: FONT_FAMILY,
          fontWeight: "bold",
          padding: "16px 48px",
          background: "transparent",
          color: CYAN,
          border: `2px solid ${CYAN}`,
          borderRadius: 8,
          cursor: "pointer",
          letterSpacing: "0.15em",
          transition: "all 0.2s",
        }}
        onMouseOver={(e) => {
          e.currentTarget.style.background = CYAN;
          e.currentTarget.style.color = "#000";
        }}
        onMouseOut={(e) => {
          e.currentTarget.style.background = "transparent";
          e.currentTarget.style.color = CYAN;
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
        onMouseOver={(e) => (e.currentTarget.style.color = CYAN)}
        onMouseOut={(e) => (e.currentTarget.style.color = "#667")}
      >
        Login
      </a>
    </div>
  );
}

function LoginScreen({ onDone }: { onDone: () => void }) {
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

function UserMenu({ open, setOpen }: { conn: DbConnection; myIdentity: string; open: boolean; setOpen: (v: boolean) => void }) {
  return (
    <RoundButton
      onClick={() => setOpen(!open)}
      style={open ? { background: CYAN } : undefined}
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
    </RoundButton>
  );
}

function UserPanel({ conn, myIdentity, open, onClose }: { conn: DbConnection; myIdentity: string; open: boolean; onClose: () => void }) {
  const [step, setStep] = useState<"idle" | "verify">("idle");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    const onPlayerChange = () => forceUpdate((n) => n + 1);
    conn.db.player.onInsert(onPlayerChange);
    conn.db.player.onUpdate(onPlayerChange);
    conn.db.player.onDelete(onPlayerChange);
    return () => {
      conn.db.player.removeOnInsert(onPlayerChange);
      conn.db.player.removeOnUpdate(onPlayerChange);
      conn.db.player.removeOnDelete(onPlayerChange);
    };
  }, [conn]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const playerEmail = player?.verified ?? false;
  const username = player?.username || "Guest";
  const displayName = username;

  useEffect(() => {
    if (playerEmail && step === "verify") {
      setStep("idle");
      setError("");
    }
  }, [playerEmail, step]);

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
          {player?.premium ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ color: "#ffd700", fontSize: "0.8rem", fontWeight: 600 }}>★ Premium</div>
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
              {sending ? "Loading…" : "★ Subscribe to Premium"}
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
        <button
          onClick={() => setStep("verify")}
          style={btnStyle}
        >
          Link Email
        </button>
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
          Receive world reset emails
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

function PushToggle() {
  const [enabled, setEnabled] = useState(isPushEnabled());
  const [loading, setLoading] = useState(false);

  const handleToggle = async () => {
    setLoading(true);
    if (!enabled) {
      const ok = await subscribeToPush();
      setEnabled(ok);
    } else {
      await unsubscribeFromPush();
      setEnabled(false);
    }
    setLoading(false);
  };

  return (
    <div
      onClick={loading ? undefined : handleToggle}
      style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.78rem", color: "#99a", cursor: loading ? "wait" : "pointer", padding: "8px 0" }}
    >
      <div style={{
        width: 34,
        height: 18,
        borderRadius: 9,
        background: enabled ? CYAN : "#333",
        position: "relative",
        transition: "background 0.2s",
        flexShrink: 0,
        opacity: loading ? 0.5 : 1,
      }}>
        <div style={{
          width: 14,
          height: 14,
          borderRadius: "50%",
          background: "#fff",
          position: "absolute",
          top: 2,
          left: enabled ? 18 : 2,
          transition: "left 0.2s",
        }} />
      </div>
      Push notifications
    </div>
  );
}



function HelpPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <SidePanel title="How to Play" open={open} onClose={onClose}>
      <Section title="Goal">
        Conquer planets by sending probe swarms. Grow your empire and climb the leaderboard!
      </Section>

      <Section title="Planets">
        Each owned planet produces <b>1 probe per minute</b> up to its capacity.<br />
        Capacity = level × 10 (e.g. level 3 → 30 probes max).<br />
        Click your own planet to view info or upgrade it. Upgrading costs (next level × 10) probes. Max level is 10.
      </Section>

      <Section title="Attacking">
        Drag from your planet toward a target and release to open a probe slider. Choose how many probes to send.<br />
        Swarms lose <b>1 probe per grid unit</b> traveled — longer distances cost more probes. If a swarm reaches 0 probes en route, it is destroyed.
      </Section>

      <Section title="Capture">
        When your swarm arrives, enemy or neutral probes are subtracted from your swarm. If the planet's count drops below 0, you capture it with the remaining probes.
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

      <Section title="★ Premium Features">
        Subscribe to Premium to unlock powerful automations:<br /><br />
        <b>Attack Automation</b> — Automatically send probes from one of your planets to a target on a repeating schedule. Set it up via the radial menu on your planet.<br /><br />
        <b>Upgrade Automation</b> — Automatically upgrade a planet whenever it has enough probes. Your empire grows while you're away.<br /><br />
        Automations run every 10 seconds. Subscribe from the user menu (top-right).
      </Section>
    </SidePanel>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ color: CYAN, fontSize: "0.8rem", fontWeight: 600, marginBottom: 4 }}>{title}</div>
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
  activePopup,
  setActivePopup,
}: {
  conn: DbConnection;
  myIdentity: string;
  onFocusPlayer: () => void;
  activePopup: ActivePopup;
  setActivePopup: (p: ActivePopup) => void;
}) {
  const toggle = (p: ActivePopup) => setActivePopup(activePopup === p ? null : p);

  return (
    <div style={{ position: "absolute", top: 12, right: 12, zIndex: 1000, display: "flex", gap: 8, alignItems: "flex-start" }}>
      {/* Help */}
      <RoundButton onClick={() => toggle("help")} title="How to play">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </RoundButton>

      {/* Focus player */}
      <RoundButton onClick={onFocusPlayer} title="Focus player">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <line x1="12" y1="2" x2="12" y2="6" />
          <line x1="12" y1="18" x2="12" y2="22" />
          <line x1="2" y1="12" x2="6" y2="12" />
          <line x1="18" y1="12" x2="22" y2="12" />
        </svg>
      </RoundButton>

      {/* Leaderboard */}
      <RoundButton onClick={() => toggle("leaderboard")} title="Leaderboard">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="14" width="4" height="7" rx="1" />
          <rect x="10" y="8" width="4" height="13" rx="1" />
          <rect x="16" y="3" width="4" height="18" rx="1" />
        </svg>
      </RoundButton>

      {/* Logs */}
      <LogsButton conn={conn} myIdentity={myIdentity} active={activePopup === "logs"} onClick={() => toggle("logs")} />

      {/* User menu */}
      <UserMenu conn={conn} myIdentity={myIdentity} open={activePopup === "user"} setOpen={(v) => setActivePopup(v ? "user" : null)} />
    </div>
  );
}

const PAGE_SIZE = 20;

function LeaderboardPanel({
  conn,
  myIdentity,
  open,
  onClose,
  onFocusIdentity,
}: {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
  onFocusIdentity: (identity: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [, forceUpdate] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onChange = () => {
      if (debounceRef.current) return;
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        forceUpdate((n) => n + 1);
      }, 200);
    };
    conn.db.player.onInsert(onChange);
    conn.db.player.onUpdate(onChange);
    conn.db.player.onDelete(onChange);
    return () => {
      conn.db.player.removeOnInsert(onChange);
      conn.db.player.removeOnUpdate(onChange);
      conn.db.player.removeOnDelete(onChange);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [conn]);

  const players = [...conn.db.player.iter()]
    .filter((p) => !p.eliminated)
    .map((p) => ({
      identity: p.identity.toHexString(),
      username: p.username || "Guest",
      planets: p.planetCount,
      winCount: p.winCount,
    }))
    .sort((a, b) => b.planets - a.planets);

  const totalOwned = players.reduce((sum, p) => sum + p.planets, 0);

  const totalPages = Math.max(1, Math.ceil(players.length / PAGE_SIZE));
  const clamped = Math.min(page, totalPages - 1);
  const pageSlice = players.slice(clamped * PAGE_SIZE, (clamped + 1) * PAGE_SIZE);

  return (
    <SidePanel title="Leaderboard" open={open} onClose={onClose}>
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
                  onClick={() => onFocusIdentity(p.identity)}
                  style={{
                    color: isMe ? CYAN : "#fff",
                    fontWeight: isMe ? 600 : 400,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                  }}
                >
                  {p.username}
                </span>
              </div>
              <span style={{ color: "#99a", flexShrink: 0, marginLeft: 8, display: "flex", gap: 6, alignItems: "center" }}>
                {p.planets.toLocaleString()}
                <span style={{ color: totalOwned > 0 && p.planets / totalOwned > 0.5 ? "#ff4444" : "#556", fontSize: "0.7rem" }}>
                  ({totalOwned > 0 ? Math.round((p.planets / totalOwned) * 100) : 0}%)
                </span>
                {p.winCount > 0 && (
                  <span style={{ color: "#ffd700", fontSize: "0.7rem" }} title={`${p.winCount} win${p.winCount > 1 ? "s" : ""}`}>
                    W{p.winCount}
                  </span>
                )}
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
              color: clamped === 0 ? "#333" : CYAN,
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
              color: clamped >= totalPages - 1 ? "#333" : CYAN,
              cursor: clamped >= totalPages - 1 ? "default" : "pointer",
              fontSize: "0.85rem",
              fontWeight: "bold",
            }}
          >
            ›
          </button>
        </div>
      )}
    </SidePanel>
  );
}

// ── Logs ──────────────────────────────────────────────────────────────────────

function LogsButton({ conn, myIdentity, active, onClick }: { conn: DbConnection; myIdentity: string; active: boolean; onClick: () => void }) {
  const [hasUnread, setHasUnread] = useState(false);

  useEffect(() => {
    const check = () => {
      const player = [...conn.db.player.iter()].find(
        (p) => p.identity.toHexString() === myIdentity
      );
      const lastSeen = player ? Number(player.lastSeenLogId) : 0;
      const hasNew = [...conn.db.game_log.iter()].some(
        (l) => l.playerId.toHexString() === myIdentity && Number(l.logId) > lastSeen
      );
      setHasUnread(hasNew);
    };
    check();
    conn.db.game_log.onInsert(check);
    conn.db.game_log.onDelete(check);
    conn.db.player.onUpdate(check);
    return () => {
      conn.db.game_log.removeOnInsert(check);
      conn.db.game_log.removeOnDelete(check);
      conn.db.player.removeOnUpdate(check);
    };
  }, [conn, myIdentity]);

  return (
    <div style={{ position: "relative" }}>
      <RoundButton onClick={onClick} title="Logs">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#000" : "#ccc"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      </RoundButton>
      {hasUnread && (
        <div style={{
          position: "absolute",
          top: 4,
          right: 4,
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: CYAN,
          pointerEvents: "none",
        }} />
      )}
    </div>
  );
}

function LogsPanel({
  conn,
  myIdentity,
  open,
  onClose,
  onFocusPlanet,
  onViewPlayer,
}: {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
  onFocusPlanet: (x: number, y: number) => void;
  onViewPlayer: (identity: string) => void;
}) {
  const [, forceUpdate] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onChange = () => {
      if (debounceRef.current) return;
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        forceUpdate((n) => n + 1);
      }, 200);
    };
    conn.db.game_log.onInsert(onChange);
    conn.db.game_log.onDelete(onChange);
    return () => {
      conn.db.game_log.removeOnInsert(onChange);
      conn.db.game_log.removeOnDelete(onChange);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [conn]);

  // Mark logs as seen when opening
  useEffect(() => {
    if (open) {
      conn.reducers.markLogsSeen({});
    }
  }, [open, conn]);

  const logs = [...conn.db.game_log.iter()]
    .filter((l) => l.playerId.toHexString() === myIdentity)
    .sort((a, b) => Number(b.logId) - Number(a.logId));

  return (
    <SidePanel title="Logs" open={open} onClose={onClose}>
      {isPushSupported() && <PushToggle />}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {logs.map((log) => {
          const isAllianceLog = log.logType === LOG_TYPE_ALLIANCE_REQUEST || log.logType === LOG_TYPE_ALLIANCE_ACCEPTED || log.logType === LOG_TYPE_ALLIANCE_REJECTED;
          const handleClick = () => {
            if (isAllianceLog) {
              // detail format: "PlayerName|identityHex"
              const parts = log.detail.split("|");
              if (parts.length === 2) {
                onViewPlayer(parts[1]);
              }
            } else {
              onFocusPlanet(log.planetX, log.planetY);
            }
          };
          return (
            <LogCard
              key={Number(log.logId)}
              logType={log.logType}
              detail={isAllianceLog ? log.detail.split("|")[0] : log.detail}
              timestamp={log.timestamp}
              onClick={handleClick}
            />
          );
        })}
        {logs.length === 0 && (
          <div style={{ color: "#556", fontSize: "0.8rem", textAlign: "center", padding: 12 }}>
            No logs yet
          </div>
        )}
      </div>
    </SidePanel>
  );
}

function LogIcon({ type, color }: { type: string; color: string }) {
  const props = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (type) {
    case LOG_TYPE_ATTACKED:
      return <svg {...props}><path d="M14.5 17.5L3 6V3h3l11.5 11.5" /><path d="M13 7l4-4 4 4-4 4" /><path d="M7 13l-4 4 4 4 4-4" /></svg>;
    case LOG_TYPE_CONQUERED:
      return <svg {...props}><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></svg>;
    case LOG_TYPE_LOST:
      return <svg {...props}><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>;
    case LOG_TYPE_ALLIANCE_REQUEST:
      return <svg {...props}><path d="M17 21v-2a4 4 0 0 0-3-3.87" /><path d="M7 21v-2a4 4 0 0 1 3-3.87" /><circle cx="12" cy="7" r="4" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
    case LOG_TYPE_ALLIANCE_ACCEPTED:
      return <svg {...props}><polyline points="20 6 9 17 4 12" /></svg>;
    case LOG_TYPE_ALLIANCE_REJECTED:
      return <svg {...props}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
    default:
      return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>;
  }
}

const logColorMap: Record<string, string> = {
  [LOG_TYPE_ATTACKED]: "#ff4444",
  [LOG_TYPE_CONQUERED]: "#44ff88",
  [LOG_TYPE_LOST]: "#ff4444",
  [LOG_TYPE_ALLIANCE_REQUEST]: CYAN,
  [LOG_TYPE_ALLIANCE_ACCEPTED]: "#44ff88",
  [LOG_TYPE_ALLIANCE_REJECTED]: "#ff4444",
};

function LogCard({ logType, detail, timestamp, onClick }: { logType: string; detail: string; timestamp: { toMillis(): bigint }; onClick: () => void }) {
  const color = logColorMap[logType] || "#99a";

  const timeAgo = formatTimeAgo(Number(timestamp.toMillis()));

  return (
    <div
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px",
        borderRadius: 6,
        background: "rgba(255,255,255,0.03)",
        border: "1px solid #1a1a2e",
        cursor: "pointer",
        transition: "background 0.15s",
      }}
      onMouseOver={(e) => (e.currentTarget.style.background = "rgba(0,229,255,0.06)")}
      onMouseOut={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.03)")}
    >
      <span style={{ flexShrink: 0, display: "flex", alignItems: "center" }}><LogIcon type={logType} color={color} /></span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color, fontSize: "0.78rem", fontWeight: 600, textTransform: "capitalize" }}>
          {logType === LOG_TYPE_ATTACKED ? "Planet Attacked" : logType === LOG_TYPE_CONQUERED ? "Planet Conquered" : logType === LOG_TYPE_LOST ? "Planet Lost" : logType === LOG_TYPE_ALLIANCE_REQUEST ? "Alliance Request" : logType === LOG_TYPE_ALLIANCE_ACCEPTED ? "Alliance Accepted" : logType === LOG_TYPE_ALLIANCE_REJECTED ? "Alliance Rejected" : logType}
        </div>
        <div style={{ color: "#99a", fontSize: "0.72rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {detail}
        </div>
      </div>
      <span style={{ color: "#556", fontSize: "0.68rem", flexShrink: 0, whiteSpace: "nowrap" }}>
        {timeAgo}
      </span>
    </div>
  );
}

function formatTimeAgo(ms: number): string {
  const now = Date.now();
  const diff = Math.max(0, now - ms);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
