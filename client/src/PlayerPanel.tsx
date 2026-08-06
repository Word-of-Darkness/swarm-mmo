import { useEffect, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import { FONT_FAMILY, CYAN, hueToColor, sunEnergyPerTick } from "./constants";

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

      {player.collapseCount > 0 && (
        <div style={{ color: "#99a", fontSize: "0.8rem" }}>
          Galaxies collapsed: {player.collapseCount.toLocaleString()}
          <span style={{ color: "#556" }}>
            {" "}({sunEnergyPerTick(player.collapseCount)} energy/sun/min)
          </span>
        </div>
      )}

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

    </SidePanel>
  );
}
