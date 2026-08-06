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

/**
 * The set of identities that count as "me or my ally": the player's whole clan roster,
 * or just the player themselves when they have no clan. Always includes `myIdentity`.
 *
 * Client mirror of the server's `get_alliance_group`, which the server feeds into
 * `are_allied` / `count_galaxy_sun_control`. Keep the two in step — anything gating UI
 * on ownership needs the same notion of "friendly" the server uses.
 */
export function getAllianceHexes(conn: DbConnection, myIdentity: string): Set<string> {
  const membership = getMyClanMembership(conn, myIdentity);
  if (!membership) return new Set([myIdentity]);
  const hexes = new Set<string>([myIdentity]);
  for (const m of conn.db.clan_member.iter()) {
    if (m.clanId === membership.clanId) hexes.add(m.playerId.toHexString());
  }
  return hexes;
}
