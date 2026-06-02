import { DbConnection } from "./generated";

/**
 * Find the clan_member row for the given player identity, or undefined if the
 * player is not in a clan. Centralizes the "my clan membership" lookup that was
 * previously duplicated across several panels and the game canvas.
 */
export function getMyClanMembership(conn: DbConnection, myIdentity: string) {
  for (const m of conn.db.clan_member.iter()) {
    if (m.playerId.toHexString() === myIdentity) return m;
  }
  return undefined;
}

/**
 * Resolve the given player's clan together with their membership row, or null
 * if they are not in a clan (or the clan row is missing).
 */
export function getMyClan(conn: DbConnection, myIdentity: string) {
  const membership = getMyClanMembership(conn, myIdentity);
  if (!membership) return null;
  for (const c of conn.db.clan.iter()) {
    if (Number(c.clanId) === Number(membership.clanId)) {
      return { membership, clan: c };
    }
  }
  return null;
}
