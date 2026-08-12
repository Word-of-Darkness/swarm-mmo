import { useRef, useState } from "react";
import { HelpCircle, Crosshair, Trophy, Users, Bell, MessageSquare, CircleUser, Palette, FlaskConical, SlidersHorizontal, MoreHorizontal } from "lucide-react";
import { sitePath, useLocale, useT } from "./i18n";
import { DbConnection } from "./generated";
import IconButton from "./IconButton";
import InstallButton from "./InstallButton";
import RadialMenu, { type RadialMenuItem } from "./RadialMenu";
import { CYAN } from "./constants";
import { useViewport } from "./useViewport";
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

function UserMenu({ conn, myIdentity, open, setOpen, size }: { conn: DbConnection; myIdentity: string; open: boolean; setOpen: (v: boolean) => void; size: number }) {
  const t = useT();
  useDbChange([conn.db.player]);
  const player = findPlayerByHex(conn, myIdentity);
  const isGuest = !(player?.verified ?? false);

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <IconButton
        icon={<CircleUser size={18} />}
        label={t("rim.account")} data-testid="btn-account"
        size={size}
        active={open}
        onClick={() => setOpen(!open)}
        title={t("topbar.account")}
      />
      {isGuest && <Badge color="#ff9900" />}
    </div>
  );
}

function LogsButton({ conn, myIdentity, active, onClick, size }: { conn: DbConnection; myIdentity: string; active: boolean; onClick: () => void; size: number }) {
  const t = useT();
  useDbChange([conn.db.game_log, conn.db.player_private]);

  const priv = findPlayerPrivateByHex(conn, myIdentity);
  const lastSeen = priv ? Number(priv.lastSeenLogId) : 0;
  let hasUnread = false;
  for (const l of conn.db.game_log.iter()) {
    if (hexOf(l.playerId) === myIdentity && Number(l.logId) > lastSeen) { hasUnread = true; break; }
  }

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <IconButton icon={<Bell size={18} />} label={t("rim.logs")} data-testid="btn-logs" size={size} active={active} onClick={onClick} title={t("topbar.logs")} />
      {hasUnread && <Badge color={CYAN} />}
    </div>
  );
}

function ChatButton({ conn, myIdentity, active, onClick, size }: { conn: DbConnection; myIdentity: string; active: boolean; onClick: () => void; size: number }) {
  const t = useT();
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
      <IconButton icon={<MessageSquare size={18} />} label={t("rim.chat")} data-testid="btn-chat" size={size} active={active} onClick={onClick} title={t("topbar.chat")} />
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
  const t = useT();
  const locale = useLocale();
  const { phone } = useViewport();
  const toggle = (p: ActivePopup) => setActivePopup(activePopup === p ? null : p);

  // 11 buttons at 52px need 632px of a 366px-wide phone. The row used to become a
  // horizontal scroller with the scrollbar hidden, which put account, chat and logs off
  // the right edge with nothing to say they were there. On a phone the five entries that
  // are not reached mid-fight move into one More menu, and the buttons shrink to 44 (the
  // touch-target floor), which fits the remaining seven in one row at 356px.
  const size = phone ? 44 : 52;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [moreAt, setMoreAt] = useState({ x: 0, y: 0 });

  // The plain buttons, in row order. `secondary` marks the ones that move into the More
  // menu on a phone: help, ranks, clan, tech and skins are all things you open between
  // fights rather than during one. Focus and Command stay in the row.
  //
  // One list rather than a phone row and a desktop row, so the order can only be defined
  // once. `RadialMenu` takes the same icon and rim label, so the menu reads like the row.
  const buttons: (RadialMenuItem & { key: string; testId: string; title: string; secondary?: boolean })[] = [
    { key: "help", testId: "btn-help", title: t("topbar.help"), secondary: true,
      icon: <HelpCircle size={18} />, label: t("rim.help"),
      action: () => window.open(sitePath(locale, "/wiki"), "_blank", "noopener") },
    { key: "focus", testId: "btn-focus", title: t("topbar.focus"),
      icon: <Crosshair size={18} />, label: t("rim.focus"), action: onFocusPlayer },
    { key: "ranks", testId: "btn-ranks", title: t("topbar.ranks"), secondary: true,
      icon: <Trophy size={18} />, label: t("rim.ranks"),
      active: activePopup === "leaderboard", action: () => toggle("leaderboard") },
    { key: "clan", testId: "btn-clan", title: t("topbar.clan"), secondary: true,
      icon: <Users size={18} />, label: t("rim.clan"),
      active: activePopup === "clan", action: () => toggle("clan") },
    { key: "tech", testId: "btn-tech", title: t("topbar.tech"), secondary: true,
      icon: <FlaskConical size={18} />, label: t("rim.tech"),
      active: activePopup === "tech", action: () => toggle("tech") },
    { key: "command", testId: "btn-command", title: t("topbar.command"),
      icon: <SlidersHorizontal size={18} />, label: t("rim.command"),
      active: activePopup === "command", action: () => toggle("command") },
    { key: "skins", testId: "btn-skins", title: t("topbar.skins"), secondary: true,
      icon: <Palette size={18} />, label: t("rim.skins"),
      active: activePopup === "cosmetics", action: () => toggle("cosmetics") },
  ];
  const inRow = phone ? buttons.filter((b) => !b.secondary) : buttons;
  const inMenu = buttons.filter((b) => b.secondary);

  return (
    <>
      <div
        className="nav-scroll"
        style={{
          position: "absolute",
          // Clear of the notch in landscape and of the status bar when installed as a PWA.
          top: "calc(12px + env(safe-area-inset-top))",
          right: "calc(12px + env(safe-area-inset-right))",
          zIndex: 1000,
          display: "flex",
          gap: 8,
          alignItems: "flex-start",
          // Never grow past the viewport. The More menu means this should no longer
          // overflow on a phone, but the scroller stays as the backstop for a narrow
          // landscape window and for a locale whose install label runs long.
          maxWidth: "calc(100vw - 24px)",
          overflowX: "auto",
          overflowY: "hidden",
          WebkitOverflowScrolling: "touch",
        }}
      >
        <InstallButton />
        {inRow.map((b) => (
          <IconButton
            key={b.key}
            style={{ flexShrink: 0 }}
            icon={b.icon}
            label={b.label}
            data-testid={b.testId}
            size={size}
            active={b.active}
            onClick={b.action}
            title={b.title}
          />
        ))}
        <LogsButton conn={conn} myIdentity={myIdentity} active={activePopup === "logs"} onClick={() => toggle("logs")} size={size} />
        <ChatButton conn={conn} myIdentity={myIdentity} active={activePopup === "chat"} onClick={() => toggle("chat")} size={size} />
        <UserMenu conn={conn} myIdentity={myIdentity} open={activePopup === "user"} setOpen={(v) => setActivePopup(v ? "user" : null)} size={size} />
        {phone && (
          <IconButton
            ref={moreRef}
            style={{ flexShrink: 0 }}
            icon={<MoreHorizontal size={18} />}
            label={t("rim.more")}
            data-testid="btn-more"
            size={size}
            active={moreOpen}
            title={t("topbar.more")}
            onClick={() => {
              // Anchor the ring on the button. `RadialMenu` clamps it back inside the
              // viewport, which for a button in the top-right corner it always will.
              const r = moreRef.current?.getBoundingClientRect();
              if (r) setMoreAt({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
              setMoreOpen((v) => !v);
            }}
          />
        )}
      </div>
      {moreOpen && (
        <RadialMenu
          x={moreAt.x}
          y={moreAt.y}
          items={inMenu.map((b) => ({
            icon: b.icon,
            label: b.label,
            active: b.active,
            testId: b.testId,
            // Close first: every one of these opens a panel or a tab, and leaving the ring
            // over it would cover what the player just asked for.
            action: () => { setMoreOpen(false); b.action?.(); },
          }))}
          onClose={() => setMoreOpen(false)}
        />
      )}
    </>
  );
}
