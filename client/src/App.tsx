import { useEffect, useState, useRef } from "react";
import { connect, onConnected, onConnectFailed, onTokenInvalid, hasToken, getConnectedIdentity, getFingerprint } from "./db";
import { DbConnection } from "./generated";
import GameCanvas, { type GameCanvasHandle } from "./GameCanvas";
import { LandingScreen, LoginScreen } from "./LandingScreen";
import TopBar from "./TopBar";
import HelpPanel from "./HelpPanel";
import LeaderboardPanel from "./LeaderboardPanel";
import LogsPanel from "./LogsPanel";
import UserPanel from "./UserPanel";
import PlayerPanel from "./PlayerPanel";
import QuestPanel from "./QuestPanel";
import VoidTimer from "./VoidTimer";
import ChatPanel from "./ChatPanel";
import ClanPanel from "./ClanPanel";
import InstallPrompt from "./InstallPrompt";
import { initPushIfEnabled } from "./pushNotifications";
import { FONT_FAMILY, CYAN } from "./constants";

type Screen = "landing" | "login" | "game";
type ActivePopup = "help" | "leaderboard" | "logs" | "chat" | "user" | "player" | "clan" | null;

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
  const [connectFailed, setConnectFailed] = useState(false);
  const [guestError, setGuestError] = useState<string | null>(null);
  const [activePopup, setActivePopup] = useState<ActivePopup>(null);
  const [viewedPlayerIdentity, setViewedPlayerIdentity] = useState<string | null>(null);
  const [winnerName, setWinnerName] = useState<string | null>(null);
  const [winWorldNumber, setWinWorldNumber] = useState<number>(0);
  // True once the won world has actually reset into a fresh one (winner cleared).
  // Until then the splash announces the win but withholds the RESPAWN button,
  // since there is no new world to respawn into yet (autostart may be disabled).
  const [newWorldReady, setNewWorldReady] = useState(false);
  const [isMinimapActive, setIsMinimapActive] = useState(false);
  const connectingRef = useRef(false);
  const connRef = useRef<DbConnection | null>(null);
  const pendingCallbacksRef = useRef<((c: DbConnection) => void)[]>([]);
  const gameRef = useRef<GameCanvasHandle>(null);

  const doConnect = (cb?: (c: DbConnection) => void) => {
    if (connectingRef.current) {
      if (connRef.current) {
        if (cb) cb(connRef.current);
      } else if (cb) {
        pendingCallbacksRef.current.push(cb);
      }
      return;
    }
    connectingRef.current = true;
    setConnectFailed(false);

    connect();
    onConnectFailed(() => {
      setConnectFailed(true);
    });
    onConnected((c, reconnect) => {
      connRef.current = c;
      setConn(c);
      setConnectFailed(false);
      const id = getConnectedIdentity();
      setMyIdentity(id);
      initPushIfEnabled();
      // On reconnect, don't re-evaluate the screen — keep user where they were
      if (!reconnect && cb) cb(c);
      // Flush any pending callbacks queued while connection was in progress
      if (!reconnect) {
        const pending = pendingCallbacksRef.current.splice(0);
        for (const pendingCb of pending) pendingCb(c);
      }
    });
  };

  const hasPlayer = (c: DbConnection, identity: string): boolean => {
    return [...c.db.player.iter()].some(
      (p) => p.identity.toHexString() === identity && !p.eliminated
    );
  };

  // Watch game_state and player elimination when connected
  useEffect(() => {
    if (!conn || !myIdentity) return;

    const applyWinner = (state: { winnerIdentity: unknown; winnerName: string; worldNumber: number }) => {
      if (state.winnerIdentity) {
        setWinnerName(state.winnerName);
        setWinWorldNumber(state.worldNumber);
      }
    };

    // Sync with the current game_state from SpacetimeDB on mount. Reading an
    // external store and seeding local state is the documented exception to
    // the no-setState-in-effect rule.
    const currentState = [...conn.db.game_state.iter()][0];
    if (currentState) applyWinner(currentState);

    // Watch for winner announcements
    const onStateInsert = (_ctx: unknown, state: { winnerIdentity: unknown; winnerName: string; worldNumber: number }) => {
      applyWinner(state);
    };
    const onStateUpdate = (_ctx: unknown, _old: unknown, state: { winnerIdentity: unknown; winnerName: string; worldNumber: number }) => {
      if (state.winnerIdentity) {
        // A winner was just announced — round over, awaiting (or just before) reset.
        applyWinner(state);
        setNewWorldReady(false);
      } else {
        // Winner cleared => the world reset actually happened. Keep the overlay
        // (don't clear winnerName) but enable RESPAWN now that a fresh world exists.
        setNewWorldReady(true);
      }
    };

    conn.db.game_state.onInsert(onStateInsert);
    conn.db.game_state.onUpdate(onStateUpdate);

    return () => {
      conn.db.game_state.removeOnInsert(onStateInsert);
      conn.db.game_state.removeOnUpdate(onStateUpdate);
    };
  }, [conn, myIdentity, screen]);

  // Auto-focus player when entering the game screen (spawn / respawn)
  useEffect(() => {
    if (screen === "game") {
      // Delay to allow GameCanvas to mount and populate data
      const timer = setTimeout(() => gameRef.current?.focusPlayer(), 100);
      return () => clearTimeout(timer);
    }
  }, [screen]);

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
    setWinnerName(null);
    setConnectFailed(false);
    setGuestError(null);
    doConnect(async (c) => {
      const id = getConnectedIdentity();
      if (hasPlayer(c, id)) {
        setScreen("game");
        return;
      }
      try {
        const fingerprint = await getFingerprint();
        await c.reducers.playAsGuest({ fingerprint });
        setScreen("game");
      } catch (err) {
        // Server rejected the guest (one-per-fingerprint cap) or the call
        // failed — stay on the landing screen and surface the reason.
        setGuestError(err instanceof Error ? err.message : "Could not start a guest session.");
        connectingRef.current = false;
      }
    });
  };

  const handleRetry = () => {
    connectingRef.current = false;
    setConnectFailed(false);
    handlePlay();
  };

  // Handle premium success/cancelled URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const premiumStatus = params.get("premium");
    if (premiumStatus === "success" || premiumStatus === "cancelled") {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const handleLogin = () => {
    doConnect(() => setScreen("login"));
  };

  if (screen === "landing") {
    return <LandingScreen onPlay={handlePlay} onLogin={handleLogin} connectFailed={connectFailed} onRetry={handleRetry} guestError={guestError} />;
  }

  if (screen === "login") {
    return <LoginScreen onDone={() => {
      // Reset connecting state so doConnect re-evaluates after potential token swap
      connectingRef.current = false;
      setGuestError(null);
      doConnect(async (c) => {
        const id = getConnectedIdentity();
        if (hasPlayer(c, id)) {
          setScreen("game");
          return;
        }
        try {
          const fingerprint = await getFingerprint();
          await c.reducers.playAsGuest({ fingerprint });
          setScreen("game");
        } catch (err) {
          // Guest rejected (one-per-fingerprint cap) — bounce back to landing
          // with the reason; the user can log in with their email instead.
          setGuestError(err instanceof Error ? err.message : "Could not start a guest session.");
          connectingRef.current = false;
          setScreen("landing");
        }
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
      <GameCanvas ref={gameRef} conn={conn} myIdentity={myIdentity} onPlayerSelect={openPlayerPanel} onZoomStateChange={setIsMinimapActive} />
      <TopBar
        conn={conn}
        myIdentity={myIdentity}
        onFocusPlayer={() => gameRef.current?.focusPlayer()}
        activePopup={activePopup}
        setActivePopup={setActivePopup}
      />
      {activePopup === "help" && <HelpPanel open onClose={() => setActivePopup(null)} />}
      {activePopup === "leaderboard" && <LeaderboardPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onFocusIdentity={openPlayerPanel} />}
      {activePopup === "logs" && <LogsPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onFocusPlanet={(x, y) => { gameRef.current?.focusPlanet(x, y); setActivePopup(null); }} />}
      {activePopup === "chat" && <ChatPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} />}
      {activePopup === "clan" && <ClanPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onViewPlayer={openPlayerPanel} />}
      {activePopup === "user" && <UserPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} />}
      {activePopup === "player" && <PlayerPanel conn={conn} myIdentity={myIdentity} viewedIdentity={viewedPlayerIdentity} open onClose={() => setActivePopup(null)} onFocusMap={(id) => { gameRef.current?.focusIdentity(id); }} />}
      {!isMinimapActive && <QuestPanel conn={conn} myIdentity={myIdentity} />}
      {!winnerName && <VoidTimer conn={conn} />}
      <InstallPrompt />
      {winnerName && (
        <div style={{
          position: "absolute",
          inset: 0,
          background: "rgba(8, 8, 15, 0.92)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 9999,
          fontFamily: FONT_FAMILY,
        }}>
          <h1 style={{
            fontSize: "clamp(1.5rem, 5vw, 3rem)",
            fontWeight: 900,
            color: CYAN,
            textShadow: "0 0 40px rgba(0,229,255,0.5)",
            letterSpacing: "0.1em",
            marginBottom: 16,
            textAlign: "center",
          }}>
            {winnerName} won World {winWorldNumber}
          </h1>
          <p style={{
            color: "#ccc",
            fontSize: "1.1rem",
            marginBottom: 32,
            textAlign: "center",
          }}>
            {newWorldReady
              ? "A new world has started. Claim your territory!"
              : "This world is over. A new world will begin soon."}
          </p>
          {newWorldReady && (
          <button
            onClick={() => {
              setWinnerName(null);
              setNewWorldReady(false);
              if (conn) {
                // Respawn after a world win: the player row already exists, so
                // the fingerprint cap never rejects here. Still pass the
                // fingerprint to keep this device's mapping fresh.
                getFingerprint().then((fingerprint) =>
                  conn.reducers.playAsGuest({ fingerprint })
                ).catch(() => {});
                setTimeout(() => gameRef.current?.focusPlayer(), 500);
              }
            }}
            style={{
              fontSize: "1.3rem",
              fontFamily: FONT_FAMILY,
              fontWeight: "bold",
              padding: "14px 44px",
              background: "transparent",
              color: CYAN,
              border: `2px solid ${CYAN}`,
              borderRadius: 8,
              cursor: "pointer",
              letterSpacing: "0.12em",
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
            RESPAWN
          </button>
          )}
        </div>
      )}
    </div>
  );
}
