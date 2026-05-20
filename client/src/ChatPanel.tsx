import { useEffect, useRef, useState, useMemo } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import { CYAN, FONT_FAMILY, hueToColor } from "./constants";
import { useDbChange } from "./useDbChange";

const MAX_MESSAGE_LENGTH = 200;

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
  useDbChange([conn.db.chat_message, conn.db.player]);

  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const wasAtBottomRef = useRef(true);

  const allMessages = [...conn.db.chat_message.iter()];
  const messages = useMemo(
    () => allMessages.sort((a, b) => Number(a.messageId) - Number(b.messageId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allMessages.length, allMessages[allMessages.length - 1]?.messageId]
  );

  // Mark chat as seen when opening or when new messages arrive while open
  useEffect(() => {
    if (open && messages.length > 0) {
      conn.reducers.markChatSeen({});
    }
  }, [open, conn, messages.length]);

  // Auto-scroll to bottom when new messages arrive (only if already at bottom)
  useEffect(() => {
    const el = scrollRef.current;
    if (el && wasAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (el) {
      wasAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    }
  };

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    conn.reducers.sendChatMessage({ content: trimmed });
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

  return (
    <SidePanel title="Chat" open={open} onClose={onClose}>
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
            No messages yet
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
          placeholder="Type a message..."
          maxLength={MAX_MESSAGE_LENGTH}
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
          disabled={!draft.trim()}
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

function formatTimeAgo(ms: number): string {
  const now = Date.now();
  const diff = Math.max(0, now - ms);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
