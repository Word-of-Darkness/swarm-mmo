import { useEffect, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import { FONT_FAMILY, CYAN, hueToColor } from "./constants";

interface Props {
  conn: DbConnection;
  myIdentity: string;
  viewedIdentity: string | null;
  open: boolean;
  onClose: () => void;
  onFocusMap: (identity: string) => void;
}

export default function PlayerPanel({ conn, myIdentity, viewedIdentity, open, onClose, onFocusMap }: Props) {
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    const onChange = () => forceUpdate((n) => n + 1);
    conn.db.player.onInsert(onChange);
    conn.db.player.onUpdate(onChange);
    conn.db.player.onDelete(onChange);
    conn.db.alliance.onInsert(onChange);
    conn.db.alliance.onDelete(onChange);
    conn.db.alliance_request.onInsert(onChange);
    conn.db.alliance_request.onDelete(onChange);
    return () => {
      conn.db.player.removeOnInsert(onChange);
      conn.db.player.removeOnUpdate(onChange);
      conn.db.player.removeOnDelete(onChange);
      conn.db.alliance.removeOnInsert(onChange);
      conn.db.alliance.removeOnDelete(onChange);
      conn.db.alliance_request.removeOnInsert(onChange);
      conn.db.alliance_request.removeOnDelete(onChange);
    };
  }, [conn]);

  if (!viewedIdentity) return null;

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === viewedIdentity
  );

  if (!player) return null;

  const isMe = viewedIdentity === myIdentity;
  const username = player.username || "Guest";

  // Check alliance status
  const isAllied = [...conn.db.alliance.iter()].some(
    (a) =>
      (a.playerA.toHexString() === myIdentity && a.playerB.toHexString() === viewedIdentity) ||
      (a.playerB.toHexString() === myIdentity && a.playerA.toHexString() === viewedIdentity)
  );

  // Check pending request (either direction)
  const outgoingRequest = [...conn.db.alliance_request.iter()].find(
    (r) => r.fromPlayer.toHexString() === myIdentity && r.toPlayer.toHexString() === viewedIdentity
  );
  const incomingRequest = [...conn.db.alliance_request.iter()].find(
    (r) => r.fromPlayer.toHexString() === viewedIdentity && r.toPlayer.toHexString() === myIdentity
  );

  const handleRequestAlliance = () => {
    conn.reducers.requestAlliance({ targetHex: viewedIdentity });
  };

  const handleWithdrawRequest = () => {
    if (outgoingRequest) {
      conn.reducers.withdrawAllianceRequest({ requestId: outgoingRequest.requestId });
    }
  };

  const handleCancelAlliance = () => {
    conn.reducers.cancelAlliance({ targetHex: viewedIdentity });
  };

  const handleAccept = () => {
    if (incomingRequest) {
      conn.reducers.acceptAlliance({ requestId: incomingRequest.requestId });
    }
  };

  const handleReject = () => {
    if (incomingRequest) {
      conn.reducers.rejectAlliance({ requestId: incomingRequest.requestId });
    }
  };

  const btnStyle: React.CSSProperties = {
    fontSize: "0.8rem",
    fontFamily: FONT_FAMILY,
    fontWeight: "bold",
    padding: "7px 16px",
    background: "transparent",
    color: CYAN,
    border: `1px solid ${CYAN}`,
    borderRadius: 4,
    cursor: "pointer",
    letterSpacing: "0.05em",
    width: "100%",
  };

  return (
    <SidePanel title="Player" open={open} onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <div
          style={{
            width: 12,
            height: 12,
            borderRadius: "50%",
            background: hueToColor(player.color),
            flexShrink: 0,
          }}
        />
        <div style={{ color: "#fff", fontSize: "0.95rem", fontWeight: 600 }}>{username}</div>
      </div>

      <div style={{ color: "#99a", fontSize: "0.8rem" }}>
        Planets: {player.planetCount.toLocaleString()}
      </div>

      <button
        onClick={() => {
          onFocusMap(viewedIdentity);
          onClose();
        }}
        style={btnStyle}
      >
        Focus on Map
      </button>

      {!isMe && (
        <>
          {isAllied && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ color: "#44ff88", fontSize: "0.8rem", fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#44ff88" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-3-3.87" /><path d="M7 21v-2a4 4 0 0 1 3-3.87" /><circle cx="12" cy="7" r="4" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                Allied
              </div>
              <button
                onClick={handleCancelAlliance}
                style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
              >
                Break Alliance
              </button>
            </div>
          )}

          {!isAllied && !outgoingRequest && !incomingRequest && (
            <button onClick={handleRequestAlliance} style={btnStyle}>
              Request Alliance
            </button>
          )}

          {outgoingRequest && (
            <button
              onClick={handleWithdrawRequest}
              style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
            >
              Cancel Alliance Request
            </button>
          )}

          {incomingRequest && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ color: CYAN, fontSize: "0.8rem" }}>
                Wants to ally with you
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  onClick={handleAccept}
                  style={{ ...btnStyle, color: "#44ff88", borderColor: "#44ff88" }}
                >
                  Accept
                </button>
                <button
                  onClick={handleReject}
                  style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
                >
                  Reject
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </SidePanel>
  );
}
