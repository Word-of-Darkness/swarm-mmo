import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import { CYAN, FONT_FAMILY, hueToColor, formatTimeAgo } from "./constants";
import { useDbChange } from "./useDbChange";
import { getMyClanMembership } from "./dbHelpers";

const MAX_MESSAGE_LENGTH = 200;

type Tab = "global" | "clan";

export default function ChatPanel({
  conn,
  myIdentity,
  open,
  onClose,
}: {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
}) {
  const dbVersion = useDbChange([conn.db.chat_message, conn.db.clan_chat_message, conn.db.player, conn.db.clan_member]);

  const [tab, setTab] = useState<Tab>("global");
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const wasAtBottomRef = useRef(true);

  // Check if player is in a clan
  const myClanId = useMemo(() => {
    const membership = getMyClanMembership(conn, myIdentity);
    return membership ? Number(membership.clanId) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn, myIdentity, dbVersion]);

  const allGlobalMessages = [...conn.db.chat_message.iter()];
  const lastGlobalMessageId = allGlobalMessages[allGlobalMessages.length - 1]?.messageId;
  const globalMessages = useMemo(
    () => allGlobalMessages.sort((a, b) => Number(a.messageId) - Number(b.messageId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allGlobalMessages.length, lastGlobalMessageId]
  );

  const allClanMessages = [...conn.db.clan_chat_message.iter()].filter(
    (m) => myClanId !== null && Number(m.clanId) === myClanId
  );
  const lastClanMessageId = allClanMessages[allClanMessages.length - 1]?.messageId;
  const clanMessages = useMemo(
    () => allClanMessages.sort((a, b) => Number(a.messageId) - Number(b.messageId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allClanMessages.length, lastClanMessageId]
  );

  const messages = tab === "global" ? globalMessages : clanMessages;

  // Mark chat as seen when opening or when new messages arrive while open
  useEffect(() => {
    if (open && tab === "global" && globalMessages.length > 0) {
      conn.reducers.markChatSeen({});
    }
  }, [open, tab, conn, globalMessages.length]);

  useEffect(() => {
    if (open && tab === "clan" && clanMessages.length > 0) {
      conn.reducers.markClanChatSeen({});
    }
  }, [open, tab, conn, clanMessages.length]);

  // Newest message id in the active tab — drives the auto-scroll. Keying on the
  // id (not just length) keeps scrolling reliable across tab switches.
  const lastMessageId = messages.length ? Number(messages[messages.length - 1].messageId) : 0;
  const prevTabRef = useRef(tab);

  // Scroll to bottom when a new message arrives (only if already at bottom), and
  // always on tab switch / first render. useLayoutEffect runs before paint so the
  // jump isn't visible. A new message growing the content does not move scrollTop,
  // so the browser fires no scroll event — wasAtBottomRef still reflects the
  // pre-message position, which is exactly what we want to gate on.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const tabChanged = prevTabRef.current !== tab;
    prevTabRef.current = tab;
    if (tabChanged || wasAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lastMessageId, tab]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (el) {
      wasAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    }
  };

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (tab === "global") {
      conn.reducers.sendChatMessage({ content: trimmed });
    } else {
      conn.reducers.sendClanChatMessage({ content: trimmed });
    }
    setDraft("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Build a color map from players
  const playerColors = new Map<string, string>();
  for (const p of conn.db.player.iter()) {
    playerColors.set(p.identity.toHexString(), hueToColor(p.color));
  }

  const tabBtnStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: "5px 0",
    fontSize: "0.75rem",
    fontFamily: FONT_FAMILY,
    fontWeight: 600,
    background: active ? "rgba(0,229,255,0.12)" : "transparent",
    color: active ? CYAN : "#667",
    border: "none",
    borderBottom: active ? `2px solid ${CYAN}` : "2px solid transparent",
    cursor: "pointer",
    letterSpacing: "0.05em",
  });

  return (
    <SidePanel title="Chat" open={open} onClose={onClose}>
      {/* Tab toggle */}
      <div style={{ display: "flex", marginBottom: 8 }}>
        <button style={tabBtnStyle(tab === "global")} onClick={() => setTab("global")}>
          Global
        </button>
        <button
          style={{ ...tabBtnStyle(tab === "clan"), opacity: myClanId === null ? 0.4 : 1 }}
          onClick={() => { if (myClanId !== null) setTab("clan"); }}
          title={myClanId === null ? "Join a clan to use clan chat" : undefined}
        >
          Clan
        </button>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        style={{
          flex: 1,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 4,
          paddingBottom: 8,
        }}
      >
        {messages.map((msg) => {
          const hex = msg.senderIdentity.toHexString();
          const isMine = hex === myIdentity;
          const color = playerColors.get(hex) || "#99a";
          const timeAgo = formatTimeAgo(Number(msg.timestamp.toMillis()));

          return (
            <div
              key={Number(msg.messageId)}
              style={{
                padding: "6px 10px",
                borderRadius: 6,
                background: isMine ? "rgba(0,229,255,0.06)" : "rgba(255,255,255,0.03)",
                border: "1px solid #1a1a2e",
              }}
            >
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 2 }}>
                <span style={{ color, fontSize: "0.75rem", fontWeight: 600 }}>
                  {msg.senderName}
                </span>
                <span style={{ color: "#556", fontSize: "0.65rem", flexShrink: 0 }}>
                  {timeAgo}
                </span>
              </div>
              <div style={{ color: "#ccd", fontSize: "0.78rem", wordBreak: "break-word", whiteSpace: "pre-wrap" }}>
                {msg.content}
              </div>
            </div>
          );
        })}
        {messages.length === 0 && (
          <div style={{ color: "#556", fontSize: "0.8rem", textAlign: "center", padding: 12 }}>
            {tab === "clan" && myClanId === null
              ? "Join a clan to use clan chat"
              : "No messages yet"}
          </div>
        )}
      </div>

      {/* Input area */}
      <div style={{
        display: "flex",
        gap: 8,
        padding: "8px 0 0",
        borderTop: "1px solid #1a1a2e",
        flexShrink: 0,
      }}>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, MAX_MESSAGE_LENGTH))}
          onKeyDown={handleKeyDown}
          placeholder={tab === "clan" ? "Message your clan..." : "Type a message..."}
          maxLength={MAX_MESSAGE_LENGTH}
          disabled={tab === "clan" && myClanId === null}
          style={{
            flex: 1,
            background: "rgba(255,255,255,0.05)",
            border: "1px solid #1a1a2e",
            borderRadius: 6,
            padding: "8px 10px",
            color: "#ccd",
            fontSize: "0.8rem",
            fontFamily: FONT_FAMILY,
            outline: "none",
          }}
        />
        <button
          onClick={handleSend}
          disabled={!draft.trim() || (tab === "clan" && myClanId === null)}
          style={{
            background: draft.trim() ? CYAN : "#333",
            color: draft.trim() ? "#000" : "#666",
            border: "none",
            borderRadius: 6,
            padding: "8px 14px",
            fontSize: "0.8rem",
            fontWeight: 600,
            cursor: draft.trim() ? "pointer" : "default",
            fontFamily: FONT_FAMILY,
            flexShrink: 0,
          }}
        >
          Send
        </button>
      </div>
    </SidePanel>
  );
}

