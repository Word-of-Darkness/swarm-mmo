import { DbConnection } from "./generated";
import RoundButton from "./RoundButton";
import { CYAN } from "./constants";
import { useDbChange } from "./useDbChange";

type ActivePopup = "help" | "leaderboard" | "logs" | "chat" | "user" | "player" | "clan" | null;

// Resolve the caller's own player row without spreading the whole player table
// into an array on every (debounced) re-render — stop at the matching row.
function findMyPlayer(conn: DbConnection, myIdentity: string) {
  for (const p of conn.db.player.iter()) {
    if (p.identity.toHexString() === myIdentity) return p;
  }
  return undefined;
}

function UserMenu({ conn, myIdentity, open, setOpen }: { conn: DbConnection; myIdentity: string; open: boolean; setOpen: (v: boolean) => void }) {
  useDbChange([conn.db.player]);
  const player = findMyPlayer(conn, myIdentity);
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

  const player = findMyPlayer(conn, myIdentity);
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
  useDbChange([conn.db.chat_message, conn.db.clan_chat_message, conn.db.player, conn.db.clan_member]);

  const player = findMyPlayer(conn, myIdentity);
  const lastSeenChat = player ? Number(player.lastSeenChatId) : 0;
  const lastSeenClanChat = player ? Number(player.lastSeenClanChatId) : 0;
  const hasUnreadGlobal = [...conn.db.chat_message.iter()].some(
    (m) => Number(m.messageId) > lastSeenChat && m.senderIdentity.toHexString() !== myIdentity
  );
  const myClanMembership = [...conn.db.clan_member.iter()].find(
    (m) => m.playerId.toHexString() === myIdentity
  );
  const myClanId = myClanMembership ? Number(myClanMembership.clanId) : null;
  const hasUnreadClan = myClanId !== null && [...conn.db.clan_chat_message.iter()].some(
    (m) => Number(m.clanId) === myClanId && Number(m.messageId) > lastSeenClanChat && m.senderIdentity.toHexString() !== myIdentity
  );
  const hasUnread = hasUnreadGlobal || hasUnreadClan;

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

      <RoundButton onClick={() => toggle("clan")} title="Clan">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      </RoundButton>

      <LogsButton conn={conn} myIdentity={myIdentity} active={activePopup === "logs"} onClick={() => toggle("logs")} />

      <ChatButton conn={conn} myIdentity={myIdentity} active={activePopup === "chat"} onClick={() => toggle("chat")} />

      <UserMenu conn={conn} myIdentity={myIdentity} open={activePopup === "user"} setOpen={(v) => setActivePopup(v ? "user" : null)} />
    </div>
  );
}
