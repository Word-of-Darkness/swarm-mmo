import { useEffect, useState, useRef } from "react";
import { connect, onConnected, onTokenInvalid, hasToken, getConnectedIdentity } from "./db";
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
import InstallPrompt from "./InstallPrompt";
import { initPushIfEnabled } from "./pushNotifications";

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
      if (conn) {
        if (cb) cb(conn);
      }
      return;
    }
    connectingRef.current = true;

    connect();
    onConnected((c, reconnect) => {
      setConn(c);
      const id = getConnectedIdentity();
      setMyIdentity(id);
      initPushIfEnabled();
      // On reconnect, don't re-evaluate the screen — keep user where they were
      if (!reconnect && cb) cb(c);
    });
  };

  const hasPlayer = (c: DbConnection, identity: string): boolean => {
    return [...c.db.player.iter()].some(
      (p) => p.identity.toHexString() === identity && !p.eliminated
    );
  };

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
      <QuestPanel conn={conn} myIdentity={myIdentity} />
      <InstallPrompt />
    </div>
  );
}
