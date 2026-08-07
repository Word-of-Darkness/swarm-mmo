import { useEffect, useMemo, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import { CYAN, LOG_TYPE_ATTACKED, LOG_TYPE_CONQUERED, LOG_TYPE_LOST, LOG_TYPE_CLAN_INVITE, LOG_TYPE_CLAN_JOINED, LOG_TYPE_CLAN_KICKED, LOG_TYPE_SUPPORTED, LOG_TYPE_SUN_ATTACKED, LOG_TYPE_SUN_CONQUERED, LOG_TYPE_SUN_LOST, LOG_TYPE_SUN_SUPPORTED, LOG_TYPE_INCOMING, LOG_TYPE_SUN_INCOMING, LOG_TYPE_METEORITE, LOG_TYPE_REFERRAL, METEORITE_COLOR, formatTimeAgo } from "./constants";
import { isPushSupported, isPushEnabled, subscribeToPush, unsubscribeFromPush } from "./pushNotifications";
import { useDbChange } from "./useDbChange";
import { hexOf } from "./identityHex";

export default function LogsPanel({
  conn,
  myIdentity,
  open,
  onClose,
  onFocusPlanet,
}: {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
  onFocusPlanet: (x: number, y: number) => void;
}) {
  const dbVersion = useDbChange([conn.db.game_log, conn.db.log_preference]);

  // Mark logs as seen when opening
  useEffect(() => {
    if (open) {
      conn.reducers.markLogsSeen({});
    }
  }, [open, conn]);

  // Log types the player has unsubscribed from. Unsubscribed types are not
  // generated server-side, but already-stored entries are hidden here too so the
  // panel reflects the setting immediately.
  const disabled = useMemo(() => {
    let pref;
    for (const p of conn.db.log_preference.iter()) {
      if (hexOf(p.identity) === myIdentity) { pref = p; break; }
    }
    return new Set((pref?.disabledTypes ?? "").split(",").filter((t) => t.length > 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn, myIdentity, dbVersion]);

  const setDisabled = (next: Set<string>) => {
    conn.reducers.setLogPreferences({ disabledTypes: [...next].join(",") });
  };

  // Spreading, filtering twice and sorting the whole game_log table ran on every
  // render, including renders driven by the push-toggle state below. Keyed on the
  // debounced db version so it only re-runs when the log rows actually changed.
  const logs = useMemo(() => {
    const rows = [];
    for (const l of conn.db.game_log.iter()) {
      if (hexOf(l.playerId) === myIdentity && !disabled.has(l.logType)) rows.push(l);
    }
    return rows.sort((a, b) => Number(b.logId) - Number(a.logId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn, myIdentity, disabled, dbVersion]);

  return (
    <SidePanel title="Logs" open={open} onClose={onClose}>
      <SubscriptionsSection disabled={disabled} onChange={setDisabled} />
      {isPushSupported() && <PushToggle />}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {logs.map((log) => {
          const isClanLog = log.logType === LOG_TYPE_CLAN_INVITE || log.logType === LOG_TYPE_CLAN_JOINED || log.logType === LOG_TYPE_CLAN_KICKED;
          const handleClick = () => {
            if (isClanLog) {
              // detail format: "clanName|playerName" or "clanName|leaderName"
              // no player navigation needed
            } else {
              onFocusPlanet(log.planetX, log.planetY);
            }
          };
          return (
            <LogCard
              key={Number(log.logId)}
              logType={log.logType}
              detail={isClanLog ? log.detail.split("|").join(" — ") : log.detail}
              timestamp={log.timestamp}
              onClick={handleClick}
            />
          );
        })}
        {logs.length === 0 && (
          <div style={{ color: "#556", fontSize: "0.8rem", textAlign: "center", padding: 12 }}>
            No logs yet
          </div>
        )}
      </div>
    </SidePanel>
  );
}

function PushToggle() {
  const [enabled, setEnabled] = useState(isPushEnabled());
  const [loading, setLoading] = useState(false);

  const handleToggle = async () => {
    setLoading(true);
    if (!enabled) {
      const ok = await subscribeToPush();
      setEnabled(ok);
    } else {
      await unsubscribeFromPush();
      setEnabled(false);
    }
    setLoading(false);
  };

  return (
    <div
      onClick={loading ? undefined : handleToggle}
      style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.78rem", color: "#99a", cursor: loading ? "wait" : "pointer", padding: "8px 0" }}
    >
      <div style={{
        width: 34,
        height: 18,
        borderRadius: 9,
        background: enabled ? CYAN : "#333",
        position: "relative",
        transition: "background 0.2s",
        flexShrink: 0,
        opacity: loading ? 0.5 : 1,
      }}>
        <div style={{
          width: 14,
          height: 14,
          borderRadius: "50%",
          background: "#fff",
          position: "absolute",
          top: 2,
          left: enabled ? 18 : 2,
          transition: "left 0.2s",
        }} />
      </div>
      Push notifications
    </div>
  );
}

function SubscriptionsSection({ disabled, onChange }: { disabled: Set<string>; onChange: (next: Set<string>) => void }) {
  const [expanded, setExpanded] = useState(false);

  const toggle = (type: string) => {
    const next = new Set(disabled);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    onChange(next);
  };

  return (
    <div style={{ borderBottom: "1px solid #1a1a2e", marginBottom: 8 }}>
      <div
        onClick={() => setExpanded((e) => !e)}
        style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.78rem", color: "#99a", cursor: "pointer", padding: "8px 0" }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#99a" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ transform: expanded ? "rotate(90deg)" : "none", transition: "transform 0.15s", flexShrink: 0 }}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
        Subscriptions
      </div>
      {expanded && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingBottom: 8 }}>
          {ALL_LOG_TYPES.map((type) => {
            const enabled = !disabled.has(type);
            const color = logColorMap[type] || "#99a";
            return (
              <div
                key={type}
                onClick={() => toggle(type)}
                style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.74rem", color: enabled ? "#ccd" : "#667", cursor: "pointer", padding: "4px 0" }}
              >
                <span style={{ flexShrink: 0, display: "flex", alignItems: "center", opacity: enabled ? 1 : 0.4 }}><LogIcon type={type} color={color} /></span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{logTitleMap[type] || type}</span>
                <div style={{
                  width: 30,
                  height: 16,
                  borderRadius: 8,
                  background: enabled ? CYAN : "#333",
                  position: "relative",
                  transition: "background 0.2s",
                  flexShrink: 0,
                }}>
                  <div style={{
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    background: "#fff",
                    position: "absolute",
                    top: 2,
                    left: enabled ? 16 : 2,
                    transition: "left 0.2s",
                  }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LogIcon({ type, color }: { type: string; color: string }) {
  const props = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (type) {
    case LOG_TYPE_ATTACKED:
      return <svg {...props}><path d="M14.5 17.5L3 6V3h3l11.5 11.5" /><path d="M13 7l4-4 4 4-4 4" /><path d="M7 13l-4 4 4 4 4-4" /></svg>;
    case LOG_TYPE_CONQUERED:
      return <svg {...props}><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></svg>;
    case LOG_TYPE_LOST:
      return <svg {...props}><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>;
    case LOG_TYPE_CLAN_INVITE:
      return <svg {...props}><path d="M17 21v-2a4 4 0 0 0-3-3.87" /><path d="M7 21v-2a4 4 0 0 1 3-3.87" /><circle cx="12" cy="7" r="4" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
    case LOG_TYPE_CLAN_JOINED:
      return <svg {...props}><polyline points="20 6 9 17 4 12" /></svg>;
    case LOG_TYPE_CLAN_KICKED:
      return <svg {...props}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
    case LOG_TYPE_SUPPORTED:
      return <svg {...props}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>;
    case LOG_TYPE_SUN_ATTACKED:
      return <svg {...props}><path d="M14.5 17.5L3 6V3h3l11.5 11.5" /><path d="M13 7l4-4 4 4-4 4" /><path d="M7 13l-4 4 4 4 4-4" /></svg>;
    case LOG_TYPE_SUN_CONQUERED:
      return <svg {...props}><circle cx="12" cy="12" r="8" /><path d="M12 2v3" /><path d="M12 19v3" /><path d="M2 12h3" /><path d="M19 12h3" /></svg>;
    case LOG_TYPE_SUN_LOST:
      return <svg {...props}><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>;
    case LOG_TYPE_SUN_SUPPORTED:
      return <svg {...props}><path d="M12 3l1.5 4.5H18l-3.5 2.5L16 15l-4-2.5L8 15l1.5-5L6 7.5h4.5L12 3z" /></svg>;
    case LOG_TYPE_INCOMING:
      return <svg {...props}><path d="M12 2v10" /><path d="M8 8l4 4 4-4" /><path d="M4 18h16" /><path d="M4 22h16" /></svg>;
    case LOG_TYPE_SUN_INCOMING:
      return <svg {...props}><path d="M12 2v10" /><path d="M8 8l4 4 4-4" /><circle cx="12" cy="19" r="3" /></svg>;
    case LOG_TYPE_METEORITE:
      return <svg {...props}><circle cx="15" cy="9" r="5" /><path d="M9 15l-6 6" /><path d="M6 14l-3 3" /><path d="M10 18l-3 3" /></svg>;
    case LOG_TYPE_REFERRAL:
      return <svg {...props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="19" y1="8" x2="19" y2="14" /><line x1="22" y1="11" x2="16" y2="11" /></svg>;
    default:
      return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>;
  }
}

const logColorMap: Record<string, string> = {
  [LOG_TYPE_ATTACKED]: "#ff4444",
  [LOG_TYPE_CONQUERED]: "#44ff88",
  [LOG_TYPE_LOST]: "#ff4444",
  [LOG_TYPE_CLAN_INVITE]: CYAN,
  [LOG_TYPE_CLAN_JOINED]: "#44ff88",
  [LOG_TYPE_CLAN_KICKED]: "#ff4444",
  [LOG_TYPE_SUPPORTED]: "#44ff88",
  [LOG_TYPE_SUN_ATTACKED]: "#ff8844",
  [LOG_TYPE_SUN_CONQUERED]: "#ffd166",
  [LOG_TYPE_SUN_LOST]: "#ff8844",
  [LOG_TYPE_SUN_SUPPORTED]: "#ffd166",
  [LOG_TYPE_INCOMING]: "#ffaa44",
  [LOG_TYPE_SUN_INCOMING]: "#ffaa44",
  [LOG_TYPE_METEORITE]: METEORITE_COLOR,
  [LOG_TYPE_REFERRAL]: "#44ff88",
};

const logTitleMap: Record<string, string> = {
  [LOG_TYPE_ATTACKED]: "Planet Attacked",
  [LOG_TYPE_CONQUERED]: "Planet Conquered",
  [LOG_TYPE_LOST]: "Planet Lost",
  [LOG_TYPE_SUPPORTED]: "Planet Supported",
  [LOG_TYPE_INCOMING]: "Incoming Attack",
  [LOG_TYPE_SUN_ATTACKED]: "Sun Attacked",
  [LOG_TYPE_SUN_CONQUERED]: "Sun Conquered",
  [LOG_TYPE_SUN_LOST]: "Sun Lost",
  [LOG_TYPE_SUN_SUPPORTED]: "Sun Supported",
  [LOG_TYPE_SUN_INCOMING]: "Sun Incoming Attack",
  [LOG_TYPE_CLAN_INVITE]: "Clan Invite",
  [LOG_TYPE_CLAN_JOINED]: "Joined Clan",
  [LOG_TYPE_CLAN_KICKED]: "Kicked from Clan",
  [LOG_TYPE_METEORITE]: "Meteorite Claimed",
  [LOG_TYPE_REFERRAL]: "Invite Rewarded",
};

// Ordered list of all log types shown in the subscription settings.
const ALL_LOG_TYPES: string[] = [
  LOG_TYPE_ATTACKED,
  LOG_TYPE_CONQUERED,
  LOG_TYPE_LOST,
  LOG_TYPE_SUPPORTED,
  LOG_TYPE_INCOMING,
  LOG_TYPE_SUN_ATTACKED,
  LOG_TYPE_SUN_CONQUERED,
  LOG_TYPE_SUN_LOST,
  LOG_TYPE_SUN_SUPPORTED,
  LOG_TYPE_SUN_INCOMING,
  LOG_TYPE_METEORITE,
  LOG_TYPE_REFERRAL,
  LOG_TYPE_CLAN_INVITE,
  LOG_TYPE_CLAN_JOINED,
  LOG_TYPE_CLAN_KICKED,
];

function LogCard({ logType, detail, timestamp, onClick }: { logType: string; detail: string; timestamp: { toMillis(): bigint }; onClick: () => void }) {
  const color = logColorMap[logType] || "#99a";
  const timeAgo = formatTimeAgo(Number(timestamp.toMillis()));

  return (
    <div
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px",
        borderRadius: 6,
        background: "rgba(255,255,255,0.03)",
        border: "1px solid #1a1a2e",
        cursor: "pointer",
        transition: "background 0.15s",
      }}
      onMouseOver={(e) => (e.currentTarget.style.background = "rgba(0,229,255,0.06)")}
      onMouseOut={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.03)")}
    >
      <span style={{ flexShrink: 0, display: "flex", alignItems: "center" }}><LogIcon type={logType} color={color} /></span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color, fontSize: "0.78rem", fontWeight: 600, textTransform: "capitalize" }}>
          {logTitleMap[logType] || logType}
        </div>
        <div style={{ color: "#99a", fontSize: "0.72rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {detail}
        </div>
      </div>
      <span style={{ color: "#556", fontSize: "0.68rem", flexShrink: 0, whiteSpace: "nowrap" }}>
        {timeAgo}
      </span>
    </div>
  );
}

