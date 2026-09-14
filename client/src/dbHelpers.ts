import { DbConnection } from "./generated";
import { hexOf } from "./identityHex";

/**
 * Find a player row by identity hex, or undefined if there is none. Stops at the
 * match rather than spreading the whole player table into an array first.
 */
export function findPlayerByHex(conn: DbConnection, identityHex: string) {
  for (const p of conn.db.player.iter()) {
    if (hexOf(p.identity) === identityHex) return p;
  }
  return undefined;
}

/**
 * Whether the given player has a verified (signed-up) account rather than a guest one.
 * A missing player row counts as unverified.
 */
export function isVerifiedHex(conn: DbConnection, identityHex: string) {
  return findPlayerByHex(conn, identityHex)?.verified ?? false;
}

/**
 * The owner-only companion row (energy, credits, unread markers) for an identity.
 */
export function findPlayerPrivateByHex(conn: DbConnection, identityHex: string) {
  for (const p of conn.db.player_private.iter()) {
    if (hexOf(p.identity) === identityHex) return p;
  }
  return undefined;
}

/**
 * Find a player_score row by identity hex, or undefined if there is none.
 */
export function findPlayerScoreByHex(conn: DbConnection, identityHex: string) {
  for (const s of conn.db.player_score.iter()) {
    if (hexOf(s.identity) === identityHex) return s;
  }
  return undefined;
}

/**
 * This player's planet and sun counts, wherever they currently live: the `player_score`
 * row if it has been subscribed and reached, or the retired `player` columns otherwise.
 * Mirrors the server's own `planet_count_of` / `sun_count_of` fallback, for a client that
 * has not (yet) subscribed the `player_score` row behind a capture that already happened
 * server-side — the row it falls back to, `player`, is always held.
 */
export function planetAndSunCountOf(
  conn: DbConnection,
  identityHex: string,
  player: { planetCount: number; sunCount: number },
): { planetCount: number; sunCount: number } {
  const score = findPlayerScoreByHex(conn, identityHex);
  return score
    ? { planetCount: score.planetCount, sunCount: score.sunCount }
    : { planetCount: player.planetCount, sunCount: player.sunCount };
}

/**
 * Find the clan_member row for the given player identity, or undefined if the
 * player is not in a clan. Centralizes the "my clan membership" lookup that was
 * previously duplicated across several panels and the game canvas.
 */
export function getMyClanMembership(conn: DbConnection, myIdentity: string) {
  for (const m of conn.db.clan_member2.iter()) {
    if (hexOf(m.playerId) === myIdentity) return m;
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
  for (const c of conn.db.clan2.iter()) {
    if (Number(c.clanId) === Number(membership.clanId)) {
      return { membership, clan: c };
    }
  }
  return null;
}

/**
 * The galaxy whose centre lies closest to a grid position, or null when no galaxy row
 * has loaded yet. Unlike `galaxyCenterFor` there is no radius cut-off: a point in the
 * void between two disks still resolves to one, which is what "the galaxy you are
 * looking at" has to mean when the camera sits outside every disk.
 */
export function nearestGalaxyId(conn: DbConnection, x: number, y: number): bigint | null {
  let best: bigint | null = null;
  let bestD2 = Infinity;
  for (const g of conn.db.galaxy.iter()) {
    const dx = x - g.centerX;
    const dy = y - g.centerY;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = g.galaxyId;
    }
  }
  return best;
}

/**
 * The set of identities that count as "me or my ally": the player's whole clan roster,
 * or just the player themselves when they have no clan. Always includes `myIdentity`.
 *
 * Client mirror of the server's `get_alliance_group`, which the server feeds into
 * `are_allied` / `galaxy_sun_control`. Keep the two in step — anything gating UI
 * on ownership needs the same notion of "friendly" the server uses.
 */
export function getAllianceHexes(conn: DbConnection, myIdentity: string): Set<string> {
  const membership = getMyClanMembership(conn, myIdentity);
  if (!membership) return new Set([myIdentity]);
  const hexes = new Set<string>([myIdentity]);
  for (const m of conn.db.clan_member2.iter()) {
    if (m.clanId === membership.clanId) hexes.add(hexOf(m.playerId));
  }
  return hexes;
}
