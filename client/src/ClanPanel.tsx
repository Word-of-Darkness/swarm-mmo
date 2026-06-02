import { useMemo, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import { FONT_FAMILY, CYAN, hueToColor } from "./constants";
import { useDbChange } from "./useDbChange";
import { getMyClan } from "./dbHelpers";

interface Props {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
  onViewPlayer: (identity: string) => void;
}

export default function ClanPanel({ conn, myIdentity, open, onClose, onViewPlayer }: Props) {
  const [clanName, setClanName] = useState("");
  const [inviteUsername, setInviteUsername] = useState("");
  const [error, setError] = useState("");
  const dbVersion = useDbChange([conn.db.clan, conn.db.clan_member, conn.db.clan_invite, conn.db.player, conn.db.clan_upgrade]);

  const myClanInfo = useMemo(
    () => getMyClan(conn, myIdentity),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conn, myIdentity, dbVersion]
  );
  const myMembership = myClanInfo?.membership;
  const myClan = myClanInfo?.clan ?? null;

  const isOwner = myClan?.leader.toHexString() === myIdentity;
  const myRole = myMembership?.role ?? 0;
  // Owners and elected leaders can invite, withdraw invites, and buy upgrades.
  const isManager = isOwner || myRole === 1;

  // Pending invites for me
  const pendingInvites = useMemo(
    () => [...conn.db.clan_invite.iter()].filter((inv) => inv.toPlayer.toHexString() === myIdentity),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conn, myIdentity, dbVersion]
  );

  // Resolved member rows for my clan (player lookup done once instead of per-row).
  const clanMembers = useMemo(() => {
    if (!myClan) return [];
    const playerByHex = new Map<string, { username: string; color: number }>();
    for (const p of conn.db.player.iter()) {
      playerByHex.set(p.identity.toHexString(), { username: p.username || "Guest", color: p.color });
    }
    const leaderHex = myClan.leader.toHexString();
    return [...conn.db.clan_member.iter()]
      .filter((m) => Number(m.clanId) === Number(myClan.clanId))
      .map((m) => {
        const hex = m.playerId.toHexString();
        const player = playerByHex.get(hex);
        return {
          memberId: Number(m.memberId),
          playerIdHex: hex,
          username: player?.username ?? "Guest",
          color: player?.color ?? null,
          isMemberOwner: hex === leaderHex,
          isMemberLeader: m.role === 1,
          isMe: hex === myIdentity,
        };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn, myClan, myIdentity, dbVersion]);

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

  const handleCreate = () => {
    setError("");
    if (!clanName.trim()) {
      setError("Name cannot be empty");
      return;
    }
    conn.reducers.createClan({ name: clanName.trim() });
    setClanName("");
  };

  const handleLeave = () => {
    conn.reducers.leaveClan({});
  };

  const handleDisband = () => {
    conn.reducers.disbandClan({});
  };

  const handleAcceptInvite = (inviteId: bigint) => {
    conn.reducers.acceptClanInvite({ inviteId });
  };

  const handleRejectInvite = (inviteId: bigint) => {
    conn.reducers.rejectClanInvite({ inviteId });
  };

  const handleInviteByUsername = () => {
    setError("");
    const trimmed = inviteUsername.trim();
    if (!trimmed) return;
    const target = [...conn.db.player.iter()].find(
      (p) => p.username.toLowerCase() === trimmed.toLowerCase()
    );
    if (!target) {
      setError("Player not found");
      return;
    }
    conn.reducers.inviteToClan({ targetHex: target.identity.toHexString() });
    setInviteUsername("");
  };

  const handleWithdrawInvite = (inviteId: bigint) => {
    conn.reducers.withdrawClanInvite({ inviteId });
  };

  // Outgoing invites from my clan
  const outgoingInvites = myClan
    ? [...conn.db.clan_invite.iter()].filter(
        (inv) => Number(inv.clanId) === Number(myClan.clanId)
      )
    : [];

  return (
    <SidePanel title="Clan" open={open} onClose={onClose}>
      {/* Pending invites */}
      {pendingInvites.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ color: "#99a", fontSize: "0.75rem", marginBottom: 6, fontWeight: 600 }}>
            PENDING INVITES
          </div>
          {pendingInvites.map((inv) => {
            const clan = [...conn.db.clan.iter()].find(
              (c) => Number(c.clanId) === Number(inv.clanId)
            );
            return (
              <div key={Number(inv.inviteId)} style={{ marginBottom: 8, padding: "6px 8px", background: "rgba(0,229,255,0.05)", borderRadius: 4 }}>
                <div style={{ color: "#fff", fontSize: "0.82rem", marginBottom: 4 }}>
                  {clan?.name || "Unknown Clan"}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    onClick={() => handleAcceptInvite(inv.inviteId)}
                    style={{ ...btnStyle, color: "#44ff88", borderColor: "#44ff88", width: "auto", flex: 1 }}
                  >
                    Join
                  </button>
                  <button
                    onClick={() => handleRejectInvite(inv.inviteId)}
                    style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444", width: "auto", flex: 1 }}
                  >
                    Decline
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* No clan — create form */}
      {!myClan && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ color: "#99a", fontSize: "0.8rem" }}>You are not in a clan.</div>
          <input
            type="text"
            value={clanName}
            onChange={(e) => setClanName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            placeholder="Clan name"
            maxLength={20}
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: "0.85rem",
              padding: "7px 12px",
              background: "rgba(255,255,255,0.05)",
              border: `1px solid #333`,
              borderRadius: 4,
              color: "#fff",
              outline: "none",
            }}
          />
          {error && <div style={{ color: "#ff4444", fontSize: "0.75rem" }}>{error}</div>}
          <button onClick={handleCreate} style={btnStyle}>
            Create Clan
          </button>
        </div>
      )}

      {/* In a clan — show info */}
      {myClan && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ color: CYAN, fontSize: "1rem", fontWeight: 700 }}>{myClan.name}</div>
            {isOwner ? (
              <span style={{ color: "#ffd700", fontSize: "0.7rem", fontWeight: 600 }}>OWNER</span>
            ) : myRole === 1 ? (
              <span style={{ color: "#7fdfff", fontSize: "0.7rem", fontWeight: 600 }}>LEADER</span>
            ) : null}
          </div>

          {/* Member list */}
          <div style={{ color: "#99a", fontSize: "0.75rem", fontWeight: 600 }}>MEMBERS{" "}
            <span style={{ color: "#556" }}>({clanMembers.length}/10)</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {clanMembers.map((m) => {
                const isMemberOwner = m.isMemberOwner;
                const isMemberLeader = m.isMemberLeader;
                const isMe = m.isMe;
                return (
                  <div
                    key={m.memberId}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "4px 6px",
                      borderRadius: 3,
                      background: isMe ? "rgba(0,229,255,0.06)" : "transparent",
                    }}
                  >
                    <div
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        background: m.color !== null ? hueToColor(m.color) : "#555",
                        flexShrink: 0,
                      }}
                    />
                    <div
                      onClick={() => onViewPlayer(m.playerIdHex)}
                      style={{
                        color: isMe ? CYAN : "#fff",
                        fontSize: "0.82rem",
                        cursor: "pointer",
                        flex: 1,
                      }}
                    >
                      {m.username}
                    </div>
                    {isMemberOwner ? (
                      <span style={{ color: "#ffd700", fontSize: "0.65rem", fontWeight: 600 }} title="Owner">OWNER</span>
                    ) : isMemberLeader ? (
                      <span style={{ color: "#7fdfff", fontSize: "0.65rem", fontWeight: 600 }} title="Leader">LEADER</span>
                    ) : null}
                    {isOwner && !isMe && !isMemberOwner && (
                      <button
                        onClick={() =>
                          conn.reducers.setClanMemberRole({
                            targetHex: m.playerIdHex,
                            role: isMemberLeader ? 0 : 1,
                          })
                        }
                        title={isMemberLeader ? "Demote to member" : "Promote to leader"}
                        style={{
                          fontSize: "0.65rem",
                          fontFamily: FONT_FAMILY,
                          padding: "2px 6px",
                          background: "transparent",
                          color: "#7fdfff",
                          border: "1px solid #7fdfff",
                          borderRadius: 3,
                          cursor: "pointer",
                        }}
                      >
                        {isMemberLeader ? "Demote" : "Promote"}
                      </button>
                    )}
                    {isOwner && !isMe && (
                      <button
                        onClick={() => conn.reducers.kickFromClan({ targetHex: m.playerIdHex })}
                        style={{
                          fontSize: "0.65rem",
                          fontFamily: FONT_FAMILY,
                          padding: "2px 6px",
                          background: "transparent",
                          color: "#ff4444",
                          border: "1px solid #ff4444",
                          borderRadius: 3,
                          cursor: "pointer",
                        }}
                      >
                        Kick
                      </button>
                    )}
                  </div>
                );
              })}
          </div>

          {/* Outgoing invites + invite by username (owner & leaders only) */}
          {isManager && (
            <>
              <div style={{ color: "#99a", fontSize: "0.75rem", fontWeight: 600, marginTop: 4 }}>INVITE PLAYER</div>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  value={inviteUsername}
                  onChange={(e) => setInviteUsername(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleInviteByUsername()}
                  placeholder="Username"
                  maxLength={30}
                  style={{
                    fontFamily: FONT_FAMILY,
                    fontSize: "0.8rem",
                    padding: "6px 10px",
                    background: "rgba(255,255,255,0.05)",
                    border: "1px solid #333",
                    borderRadius: 4,
                    color: "#fff",
                    outline: "none",
                    flex: 1,
                  }}
                />
                <button onClick={handleInviteByUsername} style={{ ...btnStyle, width: "auto", padding: "6px 12px" }}>
                  Invite
                </button>
              </div>
              {error && <div style={{ color: "#ff4444", fontSize: "0.75rem" }}>{error}</div>}
              {outgoingInvites.length > 0 && (
                <div>
                  <div style={{ color: "#99a", fontSize: "0.75rem", fontWeight: 600, marginTop: 4, marginBottom: 4 }}>PENDING INVITES</div>
                  {outgoingInvites.map((inv) => {
                    const target = [...conn.db.player.iter()].find(
                      (p) => p.identity.toHexString() === inv.toPlayer.toHexString()
                    );
                    return (
                      <div
                        key={Number(inv.inviteId)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "4px 6px",
                          marginBottom: 3,
                          borderRadius: 3,
                          background: "rgba(0,229,255,0.04)",
                        }}
                      >
                        <span style={{ color: "#fff", fontSize: "0.82rem" }}>
                          {target?.username || "Unknown"}
                        </span>
                        <button
                          onClick={() => handleWithdrawInvite(inv.inviteId)}
                          style={{
                            fontSize: "0.65rem",
                            fontFamily: FONT_FAMILY,
                            padding: "2px 6px",
                            background: "transparent",
                            color: "#ff4444",
                            border: "1px solid #ff4444",
                            borderRadius: 3,
                            cursor: "pointer",
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* Clan Upgrades */}
          {(() => {
            const upgrades = [...conn.db.clan_upgrade.iter()].filter(
              (u) => Number(u.clanId) === Number(myClan.clanId)
            );
            const getLevel = (type: number) =>
              upgrades.find((u) => u.upgradeType === type)?.level ?? 0;
            const velLevel = getLevel(0);
            const conLevel = getLevel(1);
            const capLevel = getLevel(2);
            const upgradeDefs = [
              { type: 0, name: "Velocity", level: velLevel, desc: `${(1 + 0.01 * velLevel).toFixed(2)}x swarm speed`, next: `${(1 + 0.01 * (velLevel + 1)).toFixed(2)}x` },
              { type: 1, name: "Construction", level: conLevel, desc: `${(1 + 0.01 * conLevel).toFixed(2)}x production rate`, next: `${(1 + 0.01 * (conLevel + 1)).toFixed(2)}x` },
              { type: 2, name: "Capacity", level: capLevel, desc: `${(1 + 0.01 * capLevel).toFixed(2)}x probe storage`, next: `${(1 + 0.01 * (capLevel + 1)).toFixed(2)}x` },
            ];
            return (
              <div style={{ marginTop: 4 }}>
                <div style={{ color: "#99a", fontSize: "0.75rem", fontWeight: 600, marginBottom: 6 }}>
                  TECH TREE — Energy: {Number(myClan.energy).toLocaleString()}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {upgradeDefs.map((u) => {
                    const cost = 100 * (u.level + 1);
                    const canAfford = Number(myClan.energy) >= cost;
                    const atMax = u.level >= 100;
                    return (
                      <div
                        key={u.type}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "6px 8px",
                          background: "rgba(0,229,255,0.04)",
                          borderRadius: 4,
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div style={{ color: "#fff", fontSize: "0.8rem", fontWeight: 600 }}>
                            {u.name} <span style={{ color: "#99a", fontWeight: 400 }}>Lv {u.level}</span>
                          </div>
                          <div style={{ color: "#77a", fontSize: "0.7rem" }}>
                            {u.desc}
                            {!atMax && <span style={{ color: "#556" }}>{" -> "}{u.next}</span>}
                          </div>
                        </div>
                        {isManager && !atMax && (
                          <button
                            onClick={() => conn.reducers.upgradeClanTech({ upgradeType: u.type })}
                            disabled={!canAfford}
                            style={{
                              fontSize: "0.65rem",
                              fontFamily: FONT_FAMILY,
                              padding: "3px 8px",
                              background: canAfford ? "rgba(0,229,255,0.15)" : "transparent",
                              color: canAfford ? CYAN : "#555",
                              border: `1px solid ${canAfford ? CYAN : "#333"}`,
                              borderRadius: 3,
                              cursor: canAfford ? "pointer" : "default",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {cost}
                          </button>
                        )}
                        {atMax && (
                          <span style={{ color: "#ffd700", fontSize: "0.65rem" }}>MAX</span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div style={{ color: "#556", fontSize: "0.65rem", marginTop: 4 }}>
                  Upgrades apply to planets near friendly suns only.
                </div>
              </div>
            );
          })()}

          {/* Leave / Disband */}
          {isOwner ? (
            <button
              onClick={handleDisband}
              style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
            >
              Disband Clan
            </button>
          ) : (
            <button
              onClick={handleLeave}
              style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
            >
              Leave Clan
            </button>
          )}
        </div>
      )}
    </SidePanel>
  );
}
