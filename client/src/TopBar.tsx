import { DbConnection } from "./generated";
import RoundButton from "./RoundButton";
import { CYAN } from "./constants";
import { useDbChange } from "./useDbChange";

type ActivePopup = "help" | "leaderboard" | "logs" | "chat" | "user" | "player" | null;

function UserMenu({ conn, myIdentity, open, setOpen }: { conn: DbConnection; myIdentity: string; open: boolean; setOpen: (v: boolean) => void }) {
  useDbChange([conn.db.player]);
  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const isGuest = !(player?.verified ?? false);

  return (
    <div style={{ position: "relative" }}>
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
      {isGuest && (
        <div style={{
          position: "absolute",
          top: 4,
          right: 4,
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: "#ff9900",
          pointerEvents: "none",
        }} />
      )}
    </div>
  );
}

function LogsButton({ conn, myIdentity, active, onClick }: { conn: DbConnection; myIdentity: string; active: boolean; onClick: () => void }) {
  useDbChange([conn.db.game_log, conn.db.player]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const lastSeen = player ? Number(player.lastSeenLogId) : 0;
  const hasUnread = [...conn.db.game_log.iter()].some(
    (l) => l.playerId.toHexString() === myIdentity && Number(l.logId) > lastSeen
  );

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

function ChatButton({ conn, myIdentity, active, onClick }: { conn: DbConnection; myIdentity: string; active: boolean; onClick: () => void }) {
  useDbChange([conn.db.chat_message, conn.db.player]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const lastSeen = player ? Number(player.lastSeenChatId) : 0;
  const hasUnread = [...conn.db.chat_message.iter()].some(
    (m) => Number(m.messageId) > lastSeen
  );

  return (
    <div style={{ position: "relative" }}>
      <RoundButton onClick={onClick} title="Chat">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#000" : "#ccc"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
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

export default function TopBar({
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
  const openDiscord = () => {
    window.open("https://discord.gg/82mEuFVGdN", "_blank", "noopener,noreferrer");
  };

  return (
    <div style={{ position: "absolute", top: 12, right: 12, zIndex: 1000, display: "flex", gap: 8, alignItems: "flex-start" }}>
      <RoundButton onClick={() => toggle("help")} title="How to play">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </RoundButton>

      <RoundButton onClick={onFocusPlayer} title="Focus player">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <line x1="12" y1="2" x2="12" y2="6" />
          <line x1="12" y1="18" x2="12" y2="22" />
          <line x1="2" y1="12" x2="6" y2="12" />
          <line x1="18" y1="12" x2="22" y2="12" />
        </svg>
      </RoundButton>

      <RoundButton onClick={() => toggle("leaderboard")} title="Leaderboard">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="14" width="4" height="7" rx="1" />
          <rect x="10" y="8" width="4" height="13" rx="1" />
          <rect x="16" y="3" width="4" height="18" rx="1" />
        </svg>
      </RoundButton>

      <LogsButton conn={conn} myIdentity={myIdentity} active={activePopup === "logs"} onClick={() => toggle("logs")} />

      <ChatButton conn={conn} myIdentity={myIdentity} active={activePopup === "chat"} onClick={() => toggle("chat")} />

      <RoundButton onClick={openDiscord} title="Join Discord">
        <svg width="18" height="18" viewBox="0 0 127.14 96.36" fill="none" aria-hidden="true">
          <path
            fill="#ccc"
            d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0 105.89 105.89 0 0 0 19.39 8.09C2.79 32.65-1.7 56.61.55 80.24A105.73 105.73 0 0 0 32.71 96a77.7 77.7 0 0 0 6.89-11.25 68.42 68.42 0 0 1-10.84-5.18c.91-.66 1.79-1.35 2.64-2.08a75.57 75.57 0 0 0 64.32 0c.85.73 1.73 1.42 2.64 2.08a68.68 68.68 0 0 1-10.86 5.19A77.15 77.15 0 0 0 94.39 96a105.25 105.25 0 0 0 32.19-15.73c2.64-27.36-4.5-51.1-18.88-72.2ZM42.45 65.69c-6.28 0-11.45-5.76-11.45-12.85S36.06 40 42.45 40c6.43 0 11.57 5.81 11.45 12.85 0 7.09-5.14 12.85-11.45 12.85Zm42.24 0c-6.28 0-11.45-5.76-11.45-12.85S78.3 40 84.69 40c6.43 0 11.57 5.81 11.45 12.85 0 7.09-5.12 12.85-11.45 12.85Z"
          />
        </svg>
      </RoundButton>

      <UserMenu conn={conn} myIdentity={myIdentity} open={activePopup === "user"} setOpen={(v) => setActivePopup(v ? "user" : null)} />
    </div>
  );
}
