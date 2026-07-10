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
    conn.db.clan.onInsert(onChange);
    conn.db.clan.onDelete(onChange);
    conn.db.clan_member.onInsert(onChange);
    conn.db.clan_member.onDelete(onChange);
    conn.db.clan_invite.onInsert(onChange);
    conn.db.clan_invite.onDelete(onChange);
    conn.db.player_upgrade.onInsert(onChange);
    conn.db.player_upgrade.onUpdate(onChange);
    conn.db.player_upgrade.onDelete(onChange);
    return () => {
      conn.db.player.removeOnInsert(onChange);
      conn.db.player.removeOnUpdate(onChange);
      conn.db.player.removeOnDelete(onChange);
      conn.db.clan.removeOnInsert(onChange);
      conn.db.clan.removeOnDelete(onChange);
      conn.db.clan_member.removeOnInsert(onChange);
      conn.db.clan_member.removeOnDelete(onChange);
      conn.db.clan_invite.removeOnInsert(onChange);
      conn.db.clan_invite.removeOnDelete(onChange);
      conn.db.player_upgrade.removeOnInsert(onChange);
      conn.db.player_upgrade.removeOnUpdate(onChange);
      conn.db.player_upgrade.removeOnDelete(onChange);
    };
  }, [conn]);

  if (!viewedIdentity) return null;

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === viewedIdentity
  );

  if (!player) return null;

  const isMe = viewedIdentity === myIdentity;
  const username = player.username || "Guest";

  // My clan info
  const myMembership = [...conn.db.clan_member.iter()].find(
    (m) => m.playerId.toHexString() === myIdentity
  );
  const myClan = myMembership
    ? [...conn.db.clan.iter()].find((c) => Number(c.clanId) === Number(myMembership.clanId))
    : null;
  // Owner (Clan.leader) — the only one who can kick / manage roles.
  const isOwner = myClan?.leader.toHexString() === myIdentity;
  // Manager = owner OR an elected leader (role 1). Mirrors the server's
  // `is_clan_manager`, which gates invites/withdrawals. Kick stays owner-only.
  const isManager = isOwner || (myMembership?.role ?? 0) === 1;

  // Viewed player's clan info
  const viewedMembership = [...conn.db.clan_member.iter()].find(
    (m) => m.playerId.toHexString() === viewedIdentity
  );
  const viewedClan = viewedMembership
    ? [...conn.db.clan.iter()].find((c) => Number(c.clanId) === Number(viewedMembership.clanId))
    : null;

  const inSameClan = myClan && viewedClan && Number(myClan.clanId) === Number(viewedClan.clanId);

  // Pending invite from my clan to this player
  const pendingInvite = myClan
    ? [...conn.db.clan_invite.iter()].find(
        (inv) => Number(inv.clanId) === Number(myClan.clanId) && inv.toPlayer.toHexString() === viewedIdentity
      )
    : null;

  // Pending invite from their clan to me
  const incomingInvite = viewedClan
    ? [...conn.db.clan_invite.iter()].find(
        (inv) => Number(inv.clanId) === Number(viewedClan.clanId) && inv.toPlayer.toHexString() === myIdentity
      )
    : null;

  const handleInvite = () => {
    conn.reducers.inviteToClan({ targetHex: viewedIdentity });
  };

  const handleWithdrawInvite = () => {
    if (pendingInvite) {
      conn.reducers.withdrawClanInvite({ inviteId: pendingInvite.inviteId });
    }
  };

  const handleKick = () => {
    conn.reducers.kickFromClan({ targetHex: viewedIdentity });
  };

  const handleAcceptInvite = () => {
    if (incomingInvite) {
      conn.reducers.acceptClanInvite({ inviteId: incomingInvite.inviteId });
    }
  };

  const handleRejectInvite = () => {
    if (incomingInvite) {
      conn.reducers.rejectClanInvite({ inviteId: incomingInvite.inviteId });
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

      {viewedClan && (
        <div style={{ color: "#99a", fontSize: "0.8rem", display: "flex", alignItems: "center", gap: 4 }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#99a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
          {viewedClan.name}
        </div>
      )}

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
          {/* Same clan — show status + kick button for leader */}
          {inSameClan && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ color: "#44ff88", fontSize: "0.8rem", fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#44ff88" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-3-3.87" /><path d="M7 21v-2a4 4 0 0 1 3-3.87" /><circle cx="12" cy="7" r="4" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                Clan Member
              </div>
              {isOwner && (
                <button
                  onClick={handleKick}
                  style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
                >
                  Kick from Clan
                </button>
              )}
            </div>
          )}

          {/* Not in same clan + I can manage the clan + they're not in any clan: invite */}
          {!inSameClan && isManager && !viewedClan && !pendingInvite && (
            <button onClick={handleInvite} style={btnStyle}>
              Invite to Clan
            </button>
          )}

          {/* Pending invite from my clan — only a manager can withdraw it */}
          {!inSameClan && isManager && pendingInvite && (
            <button
              onClick={handleWithdrawInvite}
              style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
            >
              Cancel Clan Invite
            </button>
          )}

          {/* Incoming invite from their clan */}
          {incomingInvite && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ color: CYAN, fontSize: "0.8rem" }}>
                Invited you to join {viewedClan?.name || "their clan"}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  onClick={handleAcceptInvite}
                  style={{ ...btnStyle, color: "#44ff88", borderColor: "#44ff88" }}
                >
                  Join
                </button>
                <button
                  onClick={handleRejectInvite}
                  style={{ ...btnStyle, color: "#ff4444", borderColor: "#ff4444" }}
                >
                  Decline
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {isMe && (() => {
        const upgrades = [...conn.db.player_upgrade.iter()].filter(
          (u) => u.playerId.toHexString() === viewedIdentity
        );
        const getLevel = (type: number) =>
          upgrades.find((u) => u.upgradeType === type)?.level ?? 0;
        const velLevel = getLevel(0);
        const conLevel = getLevel(1);
        const upgradeDefs = [
          { type: 0, name: "Velocity", level: velLevel, desc: `${(1 + 0.01 * velLevel).toFixed(2)}x swarm speed`, next: `${(1 + 0.01 * (velLevel + 1)).toFixed(2)}x` },
          { type: 1, name: "Construction", level: conLevel, desc: `${(1 + 0.01 * conLevel).toFixed(2)}x production rate`, next: `${(1 + 0.01 * (conLevel + 1)).toFixed(2)}x` },
        ];
        return (
          <div style={{ marginTop: 4 }}>
            <div style={{ color: "#99a", fontSize: "0.75rem", fontWeight: 600, marginBottom: 6 }}>
              TECH TREE — Energy: {Number(player.energy).toLocaleString()}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {upgradeDefs.map((u) => {
                const cost = 100 * (u.level + 1);
                const canAfford = Number(player.energy) >= cost;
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
                    {!atMax && (
                      <button
                        onClick={() => conn.reducers.upgradePlayerTech({ upgradeType: u.type })}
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
              Upgrades apply to your planets near friendly suns only.
            </div>
          </div>
        );
      })()}
    </SidePanel>
  );
}
