import { HelpCircle, Crosshair, Trophy, Users, Bell, MessageSquare, CircleUser, Palette, FlaskConical, SlidersHorizontal } from "lucide-react";
import { DbConnection } from "./generated";
import IconButton from "./IconButton";
import InstallButton from "./InstallButton";
import { CYAN } from "./constants";
import { useDbChange } from "./useDbChange";
import { findPlayerByHex, findPlayerPrivateByHex, getMyClanMembership } from "./dbHelpers";
import { hexOf } from "./identityHex";

type ActivePopup = "leaderboard" | "logs" | "chat" | "user" | "cosmetics" | "tech" | "player" | "clan" | "command" | null;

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

function UserMenu({ conn, myIdentity, open, setOpen }: { conn: DbConnection; myIdentity: string; open: boolean; setOpen: (v: boolean) => void }) {
  useDbChange([conn.db.player]);
  const player = findPlayerByHex(conn, myIdentity);
  const isGuest = !(player?.verified ?? false);

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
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
  useDbChange([conn.db.game_log, conn.db.player_private]);

  const priv = findPlayerPrivateByHex(conn, myIdentity);
  const lastSeen = priv ? Number(priv.lastSeenLogId) : 0;
  let hasUnread = false;
  for (const l of conn.db.game_log.iter()) {
    if (hexOf(l.playerId) === myIdentity && Number(l.logId) > lastSeen) { hasUnread = true; break; }
  }

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <IconButton icon={<Bell size={18} />} label="Logs" active={active} onClick={onClick} title="Logs" />
      {hasUnread && <Badge color={CYAN} />}
    </div>
  );
}

function ChatButton({ conn, myIdentity, active, onClick }: { conn: DbConnection; myIdentity: string; active: boolean; onClick: () => void }) {
  useDbChange([conn.db.chat_message, conn.db.clan_chat_message, conn.db.player_private, conn.db.clan_member]);

  const priv = findPlayerPrivateByHex(conn, myIdentity);
  const lastSeenChat = priv ? Number(priv.lastSeenChatId) : 0;
  const lastSeenClanChat = priv ? Number(priv.lastSeenClanChatId) : 0;
  let hasUnread = false;
  for (const m of conn.db.chat_message.iter()) {
    if (Number(m.messageId) > lastSeenChat && hexOf(m.senderIdentity) !== myIdentity) { hasUnread = true; break; }
  }
  if (!hasUnread) {
    const myClanMembership = getMyClanMembership(conn, myIdentity);
    const myClanId = myClanMembership ? Number(myClanMembership.clanId) : null;
    if (myClanId !== null) {
      for (const m of conn.db.clan_chat_message.iter()) {
        if (Number(m.clanId) === myClanId && Number(m.messageId) > lastSeenClanChat
            && hexOf(m.senderIdentity) !== myIdentity) { hasUnread = true; break; }
      }
    }
  }

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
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
    <div
      className="nav-scroll"
      style={{
        position: "absolute",
        top: 12,
        right: 12,
        zIndex: 1000,
        display: "flex",
        gap: 8,
        alignItems: "flex-start",
        // Never grow past the viewport; scroll horizontally when the buttons
        // don't all fit (narrow / mobile screens).
        maxWidth: "calc(100vw - 24px)",
        overflowX: "auto",
        overflowY: "hidden",
        WebkitOverflowScrolling: "touch",
      }}
    >
      <InstallButton />
      <IconButton style={{ flexShrink: 0 }} icon={<HelpCircle size={18} />} label="Help" onClick={() => window.open("/wiki", "_blank", "noopener")} title="How to play" />
      <IconButton style={{ flexShrink: 0 }} icon={<Crosshair size={18} />} label="Focus" onClick={onFocusPlayer} title="Focus player" />
      <IconButton style={{ flexShrink: 0 }} icon={<Trophy size={18} />} label="Ranks" active={activePopup === "leaderboard"} onClick={() => toggle("leaderboard")} title="Leaderboard" />
      <IconButton style={{ flexShrink: 0 }} icon={<Users size={18} />} label="Clan" active={activePopup === "clan"} onClick={() => toggle("clan")} title="Clan" />
      <IconButton style={{ flexShrink: 0 }} icon={<FlaskConical size={18} />} label="Tech" active={activePopup === "tech"} onClick={() => toggle("tech")} title="Tech upgrades" />
      <IconButton style={{ flexShrink: 0 }} icon={<SlidersHorizontal size={18} />} label="Command" active={activePopup === "command"} onClick={() => toggle("command")} title="Command Center" />
      <IconButton style={{ flexShrink: 0 }} icon={<Palette size={18} />} label="Skins" active={activePopup === "cosmetics"} onClick={() => toggle("cosmetics")} title="Customize" />
      <LogsButton conn={conn} myIdentity={myIdentity} active={activePopup === "logs"} onClick={() => toggle("logs")} />
      <ChatButton conn={conn} myIdentity={myIdentity} active={activePopup === "chat"} onClick={() => toggle("chat")} />
      <UserMenu conn={conn} myIdentity={myIdentity} open={activePopup === "user"} setOpen={(v) => setActivePopup(v ? "user" : null)} />
    </div>
  );
}
