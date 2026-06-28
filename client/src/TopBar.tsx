import { HelpCircle, Crosshair, Trophy, Users, Bell, MessageSquare, CircleUser, Palette } from "lucide-react";
import { DbConnection } from "./generated";
import IconButton from "./IconButton";
import { CYAN } from "./constants";
import { useDbChange } from "./useDbChange";

type ActivePopup = "help" | "leaderboard" | "logs" | "chat" | "user" | "cosmetics" | "player" | "clan" | null;

// Small status dot drawn over a top-bar button (unread / unverified indicators).
function Badge({ color }: { color: string }) {
  return (
    <div style={{
      position: "absolute",
      top: 4,
      right: 4,
      width: 8,
      height: 8,
      borderRadius: "50%",
      background: color,
      pointerEvents: "none",
    }} />
  );
}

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
      <IconButton
        icon={<CircleUser size={18} />}
        label="Account"
        active={open}
        onClick={() => setOpen(!open)}
        title="User menu"
      />
      {isGuest && <Badge color="#ff9900" />}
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
      <IconButton icon={<Bell size={18} />} label="Logs" active={active} onClick={onClick} title="Logs" />
      {hasUnread && <Badge color={CYAN} />}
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
      <IconButton icon={<MessageSquare size={18} />} label="Chat" active={active} onClick={onClick} title="Chat" />
      {hasUnread && <Badge color={CYAN} />}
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
      <IconButton icon={<HelpCircle size={18} />} label="Help" active={activePopup === "help"} onClick={() => toggle("help")} title="How to play" />
      <IconButton icon={<Crosshair size={18} />} label="Focus" onClick={onFocusPlayer} title="Focus player" />
      <IconButton icon={<Trophy size={18} />} label="Ranks" active={activePopup === "leaderboard"} onClick={() => toggle("leaderboard")} title="Leaderboard" />
      <IconButton icon={<Users size={18} />} label="Clan" active={activePopup === "clan"} onClick={() => toggle("clan")} title="Clan" />
      <IconButton icon={<Palette size={18} />} label="Skins" active={activePopup === "cosmetics"} onClick={() => toggle("cosmetics")} title="Customize" />
      <LogsButton conn={conn} myIdentity={myIdentity} active={activePopup === "logs"} onClick={() => toggle("logs")} />
      <ChatButton conn={conn} myIdentity={myIdentity} active={activePopup === "chat"} onClick={() => toggle("chat")} />
      <UserMenu conn={conn} myIdentity={myIdentity} open={activePopup === "user"} setOpen={(v) => setActivePopup(v ? "user" : null)} />
    </div>
  );
}
