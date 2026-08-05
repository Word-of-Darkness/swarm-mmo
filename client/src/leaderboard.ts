// Pure leaderboard ranking. No I/O and no DB types, so it is shared by both the
// in-game LeaderboardPanel (mapping `conn.db` rows) and the server-rendered
// /leaderboard page (mapping SpacetimeDB SQL rows), and is unit-testable in
// isolation. Players rank by lifetime energy (`total_energy`); clans rank by the
// summed lifetime energy of their non-eliminated members.

/** Minimal player shape both callers can map into. `identity` is lowercase hex. */
export interface RankPlayerInput {
  identity: string;
  username: string;
  totalEnergy: number;
  eliminated: boolean;
}

/** Minimal clan shape: `id` is the numeric clan id. */
export interface RankClanInput {
  id: number;
  name: string;
}

/** Clan membership edge: which player belongs to which clan. */
export interface RankMemberInput {
  clanId: number;
  /** Player identity, lowercase hex — must match `RankPlayerInput.identity`. */
  playerId: string;
}

export interface RankedPlayer {
  identity: string;
  username: string;
  energy: number;
  clanName: string | null;
}

export interface RankedClan {
  id: number;
  name: string;
  members: number;
  energy: number;
}

/** Map each player identity to its clan name (if any). */
function buildClanNameByPlayer(
  clans: RankClanInput[],
  members: RankMemberInput[],
): Map<string, string> {
  const clanNameById = new Map<number, string>();
  for (const clan of clans) clanNameById.set(clan.id, clan.name);

  const clanNameByPlayer = new Map<string, string>();
  for (const member of members) {
    const name = clanNameById.get(member.clanId);
    if (name) clanNameByPlayer.set(member.playerId, name);
  }
  return clanNameByPlayer;
}

/**
 * Rank non-eliminated players by lifetime energy, descending. Guests keep their
 * "Guest" fallback name when username is empty.
 */
export function rankPlayers(
  players: RankPlayerInput[],
  clans: RankClanInput[] = [],
  members: RankMemberInput[] = [],
): RankedPlayer[] {
  const clanNameByPlayer = buildClanNameByPlayer(clans, members);
  return players
    .filter((p) => !p.eliminated)
    .map((p) => ({
      identity: p.identity,
      username: p.username || "Guest",
      energy: p.totalEnergy,
      clanName: clanNameByPlayer.get(p.identity) ?? null,
    }))
    .sort((a, b) => b.energy - a.energy);
}

/**
 * Aggregate clans by summed lifetime energy of their non-eliminated members,
 * counting members, then rank descending. Clans with no members are dropped.
 */
export function rankClans(
  players: RankPlayerInput[],
  clans: RankClanInput[],
  members: RankMemberInput[],
): RankedClan[] {
  const playerByIdentity = new Map<string, RankPlayerInput>();
  for (const p of players) playerByIdentity.set(p.identity, p);

  const stats = new Map<number, { name: string; members: number; energy: number }>();
  for (const clan of clans) {
    stats.set(clan.id, { name: clan.name, members: 0, energy: 0 });
  }
  for (const member of members) {
    const stat = stats.get(member.clanId);
    if (!stat) continue;
    stat.members++;
    const player = playerByIdentity.get(member.playerId);
    if (player && !player.eliminated) stat.energy += player.totalEnergy;
  }

  return [...stats.entries()]
    .map(([id, s]) => ({ id, ...s }))
    .filter((c) => c.members > 0)
    .sort((a, b) => b.energy - a.energy);
}
