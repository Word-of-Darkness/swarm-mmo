import { useEffect, useState, useRef } from "react";
import { connect, onConnected, onConnectFailed, onTokenInvalid, hasToken, getConnectedIdentity, getFingerprint, reconnectToResolveIdentity, needsIdentityResolve } from "./db";
import { DbConnection } from "./generated";
import GameCanvas, { type GameCanvasHandle } from "./GameCanvas";
import { LandingScreen, LoginScreen } from "./LandingScreen";
import TopBar from "./TopBar";
import HelpPanel from "./HelpPanel";
import LeaderboardPanel from "./LeaderboardPanel";
import LogsPanel from "./LogsPanel";
import UserPanel from "./UserPanel";
import CosmeticsPanel from "./CosmeticsPanel";
import TechPanel from "./TechPanel";
import PlayerPanel from "./PlayerPanel";
import QuestPanel from "./QuestPanel";
import ChatPanel from "./ChatPanel";
import ClanPanel from "./ClanPanel";
import InstallPrompt from "./InstallPrompt";
import { initPushIfEnabled } from "./pushNotifications";

type Screen = "landing" | "login" | "game";
type ActivePopup = "help" | "leaderboard" | "logs" | "chat" | "user" | "cosmetics" | "tech" | "player" | "clan" | null;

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
        // If the server aliased this device to an existing guest on this device
        // (previous token lost), reconnect to resolve our primary identity first;
        // the reconnect re-runs this flow with the correct identity before we
        // enter the game, so GameCanvas mounts once with the right identity.
        if (needsIdentityResolve()) {
          reconnectToResolveIdentity();
          return;
        }
        setScreen("game");
      } catch (err) {
        // The guest call failed — stay on the landing screen and surface the reason.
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

  // Handle credit-purchase success/cancelled URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const purchaseStatus = params.get("purchase");
    if (purchaseStatus === "success" || purchaseStatus === "cancelled") {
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
          // Aliased to an existing guest on this device — reconnect to re-resolve
          // the primary identity first; the reconnect re-runs this flow.
          if (needsIdentityResolve()) {
            reconnectToResolveIdentity();
            return;
          }
          setScreen("game");
        } catch (err) {
          // The guest call failed — bounce back to landing with the reason;
          // the user can log in with their email instead.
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
      {activePopup === "user" && <UserPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onRestart={() => { setActivePopup(null); setScreen("landing"); }} />}
      {activePopup === "cosmetics" && <CosmeticsPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} />}
      {activePopup === "tech" && <TechPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} />}
      {activePopup === "player" && <PlayerPanel conn={conn} myIdentity={myIdentity} viewedIdentity={viewedPlayerIdentity} open onClose={() => setActivePopup(null)} onFocusMap={(id) => { gameRef.current?.focusIdentity(id); }} />}
      {!isMinimapActive && <QuestPanel conn={conn} myIdentity={myIdentity} />}
      <InstallPrompt />
    </div>
  );
}
