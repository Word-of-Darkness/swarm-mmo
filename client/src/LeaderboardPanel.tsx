import { useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import { CYAN, FONT_FAMILY } from "./constants";
import { useDbChange } from "./useDbChange";

const PAGE_SIZE = 20;

type Tab = "players" | "clans";

export default function LeaderboardPanel({
  conn,
  myIdentity,
  open,
  onClose,
  onFocusIdentity,
}: {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
  onFocusIdentity: (identity: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState<Tab>("players");
  useDbChange([conn.db.player, conn.db.clan, conn.db.clan_member]);

  // Build clan lookup: playerId -> clanName
  const clanNameByPlayer = new Map<string, string>();
  for (const member of conn.db.clan_member.iter()) {
    const clan = [...conn.db.clan.iter()].find(
      (c) => Number(c.clanId) === Number(member.clanId)
    );
    if (clan) {
      clanNameByPlayer.set(member.playerId.toHexString(), clan.name);
    }
  }

  const players = [...conn.db.player.iter()]
    .filter((p) => !p.eliminated)
    .map((p) => ({
      identity: p.identity.toHexString(),
      username: p.username || "Guest",
      planets: p.planetCount,
      suns: p.sunCount,
      winCount: p.winCount,
      clanName: clanNameByPlayer.get(p.identity.toHexString()) || null,
    }))
    .sort((a, b) => b.planets - a.planets);

  const totalSuns = players.reduce((sum, p) => sum + p.suns, 0);

  // Clan aggregation
  const clanStats = new Map<number, { name: string; members: number; planets: number; suns: number; wins: number }>();
  for (const clan of conn.db.clan.iter()) {
    clanStats.set(Number(clan.clanId), { name: clan.name, members: 0, planets: 0, suns: 0, wins: clan.winCount });
  }
  for (const member of conn.db.clan_member.iter()) {
    const stat = clanStats.get(Number(member.clanId));
    if (!stat) continue;
    stat.members++;
    const player = [...conn.db.player.iter()].find(
      (p) => p.identity.toHexString() === member.playerId.toHexString()
    );
    if (player && !player.eliminated) {
      stat.planets += player.planetCount;
      stat.suns += player.sunCount;
    }
  }
  const clans = [...clanStats.entries()]
    .map(([id, s]) => ({ id, ...s }))
    .filter((c) => c.members > 0)
    .sort((a, b) => b.planets - a.planets);

  const totalClanSuns = clans.reduce((sum, c) => sum + c.suns, 0);

  const items = tab === "players" ? players : clans;
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const clamped = Math.min(page, totalPages - 1);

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
    <SidePanel title="Leaderboard" open={open} onClose={onClose}>
      {/* Tab toggle */}
      <div style={{ display: "flex", marginBottom: 8 }}>
        <button style={tabBtnStyle(tab === "players")} onClick={() => { setTab("players"); setPage(0); }}>
          Players
        </button>
        <button style={tabBtnStyle(tab === "clans")} onClick={() => { setTab("clans"); setPage(0); }}>
          Clans
        </button>
      </div>

      {tab === "players" && <PlayersTable players={players} totalSuns={totalSuns} page={clamped} myIdentity={myIdentity} onFocusIdentity={onFocusIdentity} />}
      {tab === "clans" && <ClansTable clans={clans} totalSuns={totalClanSuns} page={clamped} />}

      {items.length === 0 && (
        <div style={{ color: "#556", fontSize: "0.8rem", textAlign: "center", padding: 12 }}>
          {tab === "players" ? "No players yet" : "No clans yet"}
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: "flex", justifyContent: "center", gap: 12, alignItems: "center", marginTop: 4 }}>
          <button
            onClick={() => setPage(Math.max(0, clamped - 1))}
            disabled={clamped === 0}
            style={{
              background: "none",
              border: "none",
              color: clamped === 0 ? "#333" : CYAN,
              cursor: clamped === 0 ? "default" : "pointer",
              fontSize: "0.85rem",
              fontWeight: "bold",
            }}
          >
            &lsaquo;
          </button>
          <span style={{ color: "#667", fontSize: "0.75rem" }}>
            {clamped + 1} / {totalPages}
          </span>
          <button
            onClick={() => setPage(Math.min(totalPages - 1, clamped + 1))}
            disabled={clamped >= totalPages - 1}
            style={{
              background: "none",
              border: "none",
              color: clamped >= totalPages - 1 ? "#333" : CYAN,
              cursor: clamped >= totalPages - 1 ? "default" : "pointer",
              fontSize: "0.85rem",
              fontWeight: "bold",
            }}
          >
            &rsaquo;
          </button>
        </div>
      )}
    </SidePanel>
  );
}

function PlayersTable({
  players,
  totalSuns,
  page,
  myIdentity,
  onFocusIdentity,
}: {
  players: { identity: string; username: string; planets: number; suns: number; winCount: number; clanName: string | null }[];
  totalSuns: number;
  page: number;
  myIdentity: string;
  onFocusIdentity: (identity: string) => void;
}) {
  const pageSlice = players.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
      <thead>
        <tr style={{ color: "#556", fontSize: "0.7rem", textAlign: "right" }}>
          <th style={{ textAlign: "right", padding: "2px 4px", fontWeight: 400, width: 24 }}>#</th>
          <th style={{ textAlign: "left", padding: "2px 8px", fontWeight: 400 }}>Player</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>Planets</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>Suns</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>%</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>Wins</th>
        </tr>
      </thead>
      <tbody>
        {pageSlice.map((p, i) => {
          const rank = page * PAGE_SIZE + i + 1;
          const isMe = p.identity === myIdentity;
          const pct = totalSuns > 0 ? Math.round((p.suns / totalSuns) * 100) : 0;
          return (
            <tr
              key={p.identity}
              style={{
                background: isMe ? "rgba(0,229,255,0.08)" : "transparent",
                borderRadius: 4,
              }}
            >
              <td style={{ color: "#556", textAlign: "right", padding: "5px 4px" }}>{rank}</td>
              <td
                onClick={() => onFocusIdentity(p.identity)}
                style={{
                  color: isMe ? CYAN : "#fff",
                  fontWeight: isMe ? 600 : 400,
                  padding: "5px 8px",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: 120,
                  cursor: "pointer",
                }}
              >
                {p.clanName && (
                  <span style={{ color: "#667", fontSize: "0.65rem", marginRight: 4 }}>[{p.clanName}]</span>
                )}
                {p.username}
              </td>
              <td style={{ color: "#99a", textAlign: "right", padding: "5px 8px" }}>
                {p.planets.toLocaleString()}
              </td>
              <td style={{ color: "#99a", textAlign: "right", padding: "5px 8px" }}>
                {p.suns}
              </td>
              <td style={{ color: pct > 50 ? "#ff4444" : "#556", textAlign: "right", padding: "5px 8px", fontSize: "0.7rem" }}>
                {pct}%
              </td>
              <td style={{ textAlign: "right", padding: "5px 8px" }}>
                {p.winCount > 0 ? (
                  <span style={{ color: "#ffd700", fontSize: "0.7rem", display: "inline-flex", alignItems: "center", gap: 2 }} title={`${p.winCount} win${p.winCount > 1 ? "s" : ""}`}>
                    <svg width="10" height="10" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M4 2h8v1h3v3c0 1.5-1 2.5-2.5 3-.4 1.2-1.3 2.1-2.5 2.5V13h2v1H4v-1h2v-1.5C4.8 11.1 3.9 10.2 3.5 9 2 8.5 1 7.5 1 6V3h3V2z" fill="currentColor"/>
                    </svg>
                    {p.winCount}
                  </span>
                ) : (
                  <span style={{ color: "#333" }}>-</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ClansTable({
  clans,
  totalSuns,
  page,
}: {
  clans: { id: number; name: string; members: number; planets: number; suns: number; wins: number }[];
  totalSuns: number;
  page: number;
}) {
  const pageSlice = clans.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
      <thead>
        <tr style={{ color: "#556", fontSize: "0.7rem", textAlign: "right" }}>
          <th style={{ textAlign: "right", padding: "2px 4px", fontWeight: 400, width: 24 }}>#</th>
          <th style={{ textAlign: "left", padding: "2px 8px", fontWeight: 400 }}>Clan</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>Members</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>Planets</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>Suns</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>%</th>
          <th style={{ textAlign: "right", padding: "2px 8px", fontWeight: 400 }}>Wins</th>
        </tr>
      </thead>
      <tbody>
        {pageSlice.map((c, i) => {
          const rank = page * PAGE_SIZE + i + 1;
          const pct = totalSuns > 0 ? Math.round((c.suns / totalSuns) * 100) : 0;
          return (
            <tr key={c.id}>
              <td style={{ color: "#556", textAlign: "right", padding: "5px 4px" }}>{rank}</td>
              <td style={{ color: CYAN, padding: "5px 8px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 120 }}>
                {c.name}
              </td>
              <td style={{ color: "#99a", textAlign: "right", padding: "5px 8px" }}>
                {c.members}
              </td>
              <td style={{ color: "#99a", textAlign: "right", padding: "5px 8px" }}>
                {c.planets.toLocaleString()}
              </td>
              <td style={{ color: "#99a", textAlign: "right", padding: "5px 8px" }}>
                {c.suns}
              </td>
              <td style={{ color: pct > 50 ? "#ff4444" : "#556", textAlign: "right", padding: "5px 8px", fontSize: "0.7rem" }}>
                {pct}%
              </td>
              <td style={{ color: c.wins > 0 ? "#ffd700" : "#556", textAlign: "right", padding: "5px 8px" }}>
                {c.wins}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
