import { useEffect, useState, useRef, useCallback } from "react";
import { getLocale, tDefault } from "./i18n";
import { connect, onConnected, onConnectFailed, onConnectPhase, onTokenInvalid, hasToken, getConnectedIdentity, getFingerprint, reconnectToResolveIdentity, needsIdentityResolve, type ConnectPhase } from "./db";
import { DbConnection } from "./generated";
import GameCanvas, { type GameCanvasHandle } from "./GameCanvas";
import { LandingScreen, LoginScreen } from "./LandingScreen";
import TopBar from "./TopBar";
import LeaderboardPanel from "./LeaderboardPanel";
import LogsPanel from "./LogsPanel";
import UserPanel from "./UserPanel";
import CosmeticsPanel from "./CosmeticsPanel";
import TechPanel from "./TechPanel";
import CommandCenterPanel from "./CommandCenterPanel";
import PlayerPanel from "./PlayerPanel";
import QuestPanel from "./QuestPanel";
import ChatPanel from "./ChatPanel";
import ClanPanel from "./ClanPanel";
import { initPushIfEnabled } from "./pushNotifications";
import { isValidReferralCode, PLAY_PATH, REFERRAL_CODE_KEY } from "./constants";
import { hexOf } from "./identityHex";

type Screen = "landing" | "login" | "game";
type ActivePopup = "leaderboard" | "logs" | "chat" | "user" | "cosmetics" | "tech" | "player" | "clan" | "command" | null;

// Substring of the server's transient "world is being generated" error. When the world is
// full the server provisions a fresh galaxy out of band (its maintenance loop), so this is
// not a real failure — we just retry until the new galaxy is ready.
const GENERATING_MSG = "being generated";
const GUEST_RETRY_MS = 2000;
// ~80s of retries: a fresh galaxy generates in a few seconds, this is generous headroom.
const GUEST_MAX_RETRIES = 40;

/**
 * How this page load should enter the game.
 *
 * "/" is the server-rendered landing page and it links to PLAY_PATH, so a load here
 * means the visitor already pressed Play: entering directly is what they asked for,
 * and making them press a second button would be a step for nothing. The landing
 * screen below stays as the surface for connection failures and manual retries.
 */
function entryIntent(): "play" | "login" | "none" {
  const params = new URLSearchParams(window.location.search);
  if (params.get("login") === "1") return "login";
  return window.location.pathname === PLAY_PATH ? "play" : "none";
}

export default function App() {
  const [screen, setScreenRaw] = useState<Screen>(() => {
    const saved = sessionStorage.getItem("app_screen");
    if (saved === "login") return "login";
    return "landing";
  });
  // True while a user-initiated entry flow (play / login / initial resume) is still
  // waiting on the connection callback. Reconnects must re-run that callback while
  // this is set, or the landing screen stays on "CONNECTING..." forever even though
  // we are connected. Every flow ends in a setScreen, which clears it — so once the
  // user has landed somewhere, a later blip can no longer re-run the callback and
  // spawn them back into the game unbidden.
  const awaitingEntryRef = useRef(false);
  // True from mount when the URL says to enter straight away, so the landing screen
  // renders its connecting state rather than a PLAY button that is already pressed.
  const [entering, setEntering] = useState(() => entryIntent() !== "none");
  const setScreen = (s: Screen) => {
    awaitingEntryRef.current = false;
    setEntering(false);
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
  // Which step of the connect is in progress, for the splash to name. Observational only.
  const [connectPhase, setConnectPhase] = useState<ConnectPhase>("connecting");
  const [guestError, setGuestError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const retryTimerRef = useRef<number | null>(null);
  const [activePopup, setActivePopup] = useState<ActivePopup>(null);
  const [viewedPlayerIdentity, setViewedPlayerIdentity] = useState<string | null>(null);
  const connectingRef = useRef(false);
  const connRef = useRef<DbConnection | null>(null);
  const pendingCallbacksRef = useRef<((c: DbConnection) => void)[]>([]);
  const gameRef = useRef<GameCanvasHandle>(null);

  const doConnect = (cb?: (c: DbConnection) => void) => {
    // Mark the flow as pending before `cb` can run — it may complete synchronously
    // below (already-connected case) and clear the flag again via setScreen.
    if (cb) awaitingEntryRef.current = true;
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
      // Tell the server which language to write emails in. Everything drawn in the
      // browser reads the locale locally; the announcement email is composed in Node with
      // no request in scope, so the preference has to be on the row. Fire-and-forget: a
      // failure here costs a translated email, not a session.
      c.reducers.setLocale({ locale: getLocale() }).catch(() => {});
      // On reconnect, don't re-evaluate the screen — keep the user where they were.
      // Exception: an entry flow still waiting on this callback (spawn / resume),
      // which would otherwise strand the landing screen on "CONNECTING..." forever
      // even though we are connected.
      if (!reconnect || awaitingEntryRef.current) {
        if (cb) cb(c);
        // Flush any pending callbacks queued while connection was in progress
        const pending = pendingCallbacksRef.current.splice(0);
        for (const pendingCb of pending) pendingCb(c);
      }
    });
  };

  const hasPlayer = (c: DbConnection, identity: string): boolean => {
    return [...c.db.player.iter()].some(
      (p) => hexOf(p.identity) === identity && !p.eliminated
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
    onConnectPhase(setConnectPhase);
    onTokenInvalid(() => {
      setConn(null);
      setMyIdentity("");
      connectingRef.current = false;
      setScreen("landing");
    });
    // A URL that says how to enter is handled by the effect further down, next to the
    // handlers it calls. This is the plain case: the shell opened on its own, so resume
    // whatever session the stored token belongs to.
    if (entryIntent() === "none" && hasToken()) {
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

  // Spawn (or resume) the guest on connection `c`. Auto-retries the transient
  // "world is being generated" case with a friendly UI. `bounceToLandingOnError`
  // controls where a terminal failure lands (login flow returns to landing).
  const spawnAsGuest = (c: DbConnection, bounceToLandingOnError: boolean, attempt = 0) => {
    void (async () => {
      const id = getConnectedIdentity();
      if (hasPlayer(c, id)) {
        setGenerating(false);
        setScreen("game");
        return;
      }
      try {
        const fingerprint = await getFingerprint();
        const referralCode = localStorage.getItem(REFERRAL_CODE_KEY) ?? "";
        await c.reducers.playAsGuestReferred({ fingerprint, referralCode });
        // One-shot, and cleared only once the call has landed so the retry path below
        // keeps it. The server honours it for a brand-new account only, so leaving it
        // would attach this invite to whatever account is created next in this browser.
        localStorage.removeItem(REFERRAL_CODE_KEY);
        // If the server aliased this device to an existing guest on this device
        // (previous token lost), reconnect to resolve our primary identity first;
        // the reconnect re-runs this flow with the correct identity before we
        // enter the game, so GameCanvas mounts once with the right identity.
        if (needsIdentityResolve()) {
          reconnectToResolveIdentity();
          return;
        }
        setGenerating(false);
        setScreen("game");
      } catch (err) {
        const msg = err instanceof Error ? err.message : tDefault("landing.guestFailed");
        // The world is full and the server is provisioning a fresh galaxy — not a real
        // failure. Show a "generating" state and retry until the new galaxy is ready.
        if (msg.includes(GENERATING_MSG) && attempt < GUEST_MAX_RETRIES) {
          setGuestError(null);
          setGenerating(true);
          retryTimerRef.current = window.setTimeout(
            () => spawnAsGuest(c, bounceToLandingOnError, attempt + 1),
            GUEST_RETRY_MS,
          );
          return;
        }
        setGenerating(false);
        setGuestError(
          msg.includes(GENERATING_MSG)
            ? tDefault("landing.worldGenerating")
            : msg,
        );
        connectingRef.current = false;
        // Terminal failure: the user is parked on the landing screen with an error,
        // so this flow is over even when we don't navigate.
        awaitingEntryRef.current = false;
        if (bounceToLandingOnError) setScreen("landing");
      }
    })();
  };

  const handlePlay = () => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setConnectFailed(false);
    setGuestError(null);
    doConnect((c) => spawnAsGuest(c, false));
  };

  const handleRetry = () => {
    connectingRef.current = false;
    setConnectFailed(false);
    handlePlay();
  };

  // Cancel any pending guest-spawn retry when App unmounts.
  useEffect(() => () => {
    if (retryTimerRef.current !== null) clearTimeout(retryTimerRef.current);
  }, []);

  // Stable identity so the memoized GameCanvas is not re-rendered by every App render.
  // Declared here, above the early returns below, so the hook order never varies.
  const openPlayerPanel = useCallback((identity: string) => {
    setViewedPlayerIdentity(identity);
    setActivePopup("player");
  }, []);

  // Handle credit-purchase success/cancelled and referral URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // Referral link. Stashed before the query is stripped below, and in localStorage
    // rather than sessionStorage because it has to outlive the landing page: the guest
    // account is only created when PLAY is clicked, which may be after a reload.
    const ref = params.get("ref");
    if (ref && isValidReferralCode(ref)) {
      localStorage.setItem(REFERRAL_CODE_KEY, ref.trim().toUpperCase());
    }
    const purchaseStatus = params.get("purchase");
    if (purchaseStatus === "success" || purchaseStatus === "cancelled" || ref) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const handleLogin = () => {
    doConnect(() => setScreen("login"));
  };

  // Enter the way the URL asks, once, on mount. Login is checked first: somebody who
  // followed "Log in instead" wants the form, not to be resumed into the guest session
  // they already have. handlePlay covers both spawning and resuming, so a stored token
  // needs no separate branch here.
  //
  // Deferred by a tick because both handlers set state on their way to a connection:
  // doing that in the effect body re-renders the tree before the entry screen has been
  // painted, so the "CONNECTING..." state would never be seen.
  useEffect(() => {
    const intent = entryIntent();
    if (intent === "none") return;
    const timer = window.setTimeout(() => {
      if (intent === "login") handleLogin();
      else handlePlay();
    }, 0);
    return () => clearTimeout(timer);
    // Mount only: the URL is read once, and re-running this when a handler's identity
    // changes would re-enter the game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (screen === "landing") {
    return <LandingScreen onPlay={handlePlay} onLogin={handleLogin} connectFailed={connectFailed} onRetry={handleRetry} guestError={guestError} generating={generating} entering={entering} phase={connectPhase} />;
  }

  if (screen === "login") {
    return <LoginScreen onDone={() => {
      // Reset connecting state so doConnect re-evaluates after potential token swap
      connectingRef.current = false;
      setGuestError(null);
      doConnect((c) => spawnAsGuest(c, true));
    }} />;
  }

  if (!conn) return null;


  // dvh, not vh, matching what index.html sets on html/body/#root: on mobile browsers vh
  // is the taller layout viewport, which put the bottom row of chrome under the URL bar.
  return (
    <div style={{ position: "relative", width: "100vw", height: "100dvh", overflow: "hidden" }}>
      <GameCanvas ref={gameRef} conn={conn} myIdentity={myIdentity} onPlayerSelect={openPlayerPanel} />
      <TopBar
        conn={conn}
        myIdentity={myIdentity}
        onFocusPlayer={() => gameRef.current?.focusPlayer()}
        activePopup={activePopup}
        setActivePopup={setActivePopup}
      />
      {activePopup === "leaderboard" && <LeaderboardPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onFocusIdentity={openPlayerPanel} />}
      {activePopup === "logs" && <LogsPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onFocusPlanet={(x, y) => { gameRef.current?.focusPlanet(x, y); setActivePopup(null); }} />}
      {activePopup === "chat" && <ChatPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} />}
      {activePopup === "clan" && <ClanPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onViewPlayer={openPlayerPanel} />}
      {activePopup === "user" && <UserPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} onRestart={() => { setActivePopup(null); setScreen("landing"); }} />}
      {activePopup === "cosmetics" && <CosmeticsPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} />}
      {activePopup === "tech" && <TechPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} />}
      {activePopup === "command" && <CommandCenterPanel conn={conn} myIdentity={myIdentity} open onClose={() => setActivePopup(null)} canvasRef={gameRef} />}
      {activePopup === "player" && <PlayerPanel conn={conn} myIdentity={myIdentity} viewedIdentity={viewedPlayerIdentity} open onClose={() => setActivePopup(null)} onFocusMap={(id) => { gameRef.current?.focusIdentity(id); }} />}
      <QuestPanel conn={conn} myIdentity={myIdentity} />
    </div>
  );
}
