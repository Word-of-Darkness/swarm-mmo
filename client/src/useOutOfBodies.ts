import { DbConnection } from "./generated";
import { findPlayerByHex } from "./dbHelpers";
import { hexKey, identityIs } from "./identityHex";
import { useDbChange } from "./useDbChange";
import { holdsNothing } from "./outOfBodies";

/**
 * Whether the local player currently holds nothing: no planets, no suns, no black hole,
 * no base and no comet.
 *
 * Deliberately does NOT look at `conn.db.planet` or `conn.db.sun2` — both stream one
 * viewport tile at a time (see `db.ts`'s per-box body queries) and are only subscribed
 * owner-scoped while the Command Center or Focus panel happens to be open. A player who
 * has simply panned away from their empire has zero owned rows in either cache, which is
 * a cache miss, not a holdings fact (the same distinction `GameCanvas.focusIdentity`
 * draws when its own scan comes up empty). `player.planetCount`/`sunCount` are
 * server-maintained counters instead, always current and always subscribed.
 *
 * Black holes, bases and comets have no such counter, but all three tables are subscribed
 * whole regardless of viewport (see `db.ts`'s phase-2 subscription list), so scanning them
 * for the local identity is exact.
 */
export function useOutOfBodies(conn: DbConnection, myIdentity: string): boolean {
  useDbChange([conn.db.player, conn.db.black_hole, conn.db.base, conn.db.meteorite2]);

  const player = findPlayerByHex(conn, myIdentity);
  if (!player) return holdsNothing(null);

  const key = hexKey(myIdentity);
  let ownsBlackHole = false;
  for (const bh of conn.db.black_hole.iter()) {
    if (identityIs(bh.ownerId, key)) { ownsBlackHole = true; break; }
  }
  let ownsBase = false;
  for (const base of conn.db.base.iter()) {
    if (identityIs(base.ownerId, key)) { ownsBase = true; break; }
  }
  let ownsComet = false;
  for (const meteorite of conn.db.meteorite2.iter()) {
    if (identityIs(meteorite.ownerId, key)) { ownsComet = true; break; }
  }

  return holdsNothing({
    planetCount: player.planetCount,
    sunCount: player.sunCount,
    ownsBlackHole,
    ownsBase,
    ownsComet,
  });
}
