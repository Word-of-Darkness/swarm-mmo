// The derived aggregates the canvas draws from, and the tech bonuses read off them.
//
// A planet's production and swarm speed both depend on whether it sits inside the radius
// of a sun friendly to its owner, and that predicate needs three things at once: who owns
// the sun, whether that owner is a clan-mate of the planet's owner, and the distance. It
// was written out three times in GameCanvas and re-derived from scratch a fourth time in
// PlanetMenus, straight off the `sun` and `clan_member` tables. The copies had already
// drifted on the Construction coefficient. This module is the one implementation; the
// Command Center keeps its own `SunGrid` in commandCenterFacts.ts, which indexes a
// different set of suns for a different access pattern.
import { DbConnection } from "./generated";
import type { Identity } from "spacetimedb";
import type { Base, BlackHole, Meteorite } from "./generated/types";
import {
  PRODUCTION_INTERVAL_MS,
  SUN_RADIUS,
  UNREACHABLE_LOSS_PCT,
  baseDrain,
  baseUpkeepPerTick,
  constructionInterval,
  productionPerTick,
  tollAtNavigation,
  upgradeCost,
  upgradeCostAtTerraforming,
} from "./constants";
import { unitCost } from "./launchSpec";
import { TECH_VELOCITY_PER_LEVEL } from "./balance.generated";
import { hexOf, hexOfOrNull } from "./identityHex";

/**
 * Player-scoped aggregates: clan membership and tech upgrade levels. Derived from
 * `clan_member` and `player_tech`, both of which are subscribed globally, so
 * these change whenever any player anywhere joins a clan or buys an upgrade.
 * Kept separate from `BodyData` precisely because of that: a stranger's upgrade
 * must not force a rebuild of the planet and sun maps.
 */
export interface PlayerData {
  /** player identity hex -> clan id */
  playerClanMap: Map<string, number>;
  /** player identity hex -> upgrade levels the previews need.
   *  `defense` is read for the DEFENDER of an attack and `assault` for the ATTACKER, not
   *  both for the acting player: the attack dial has to know how far a target's garrison
   *  counts for, and how far its own send does, before it can say what takes it. */
  playerUpgrades: Map<string, TechLevels>;
  /** clan id -> set of member identity hexes */
  clanMemberSets: Map<number, Set<string>>;
  /** my identity + clanmates (for sun control indicator) */
  myGroup: Set<string>;
}

/**
 * Aggregates over the planet, sun and meteorite tables. These are the big ones,
 * rebuilt whenever a body row changes — which under normal server tick churn is
 * many times per second — so everything here is a single linear pass.
 *
 * `clanSuns`/`soloSuns` also depend on clan membership, so a `clan_member` change
 * invalidates this section too. That is rare compared to planet churn.
 */
export interface BodyData {
  /** clan id -> positions of suns owned by that clan */
  clanSuns: Map<number, Array<{ x: number; y: number }>>;
  /** owner hex -> positions of suns owned by clan-less ("solo") players */
  soloSuns: Map<string, Array<{ x: number; y: number }>>;
  /** "posX,posY" -> planet owner hex (null if unowned). For zoomed-out maps. */
  planetOwnerHexByPos: Map<string, string | null>;
  /** planet id -> grid position, level, galaxy and owner. Replaces the SDK's O(n) `find()`.
   *  Carries `ownerHex` for the same reason `sunById` does: a consumer resolving a planet
   *  id (`movements.ts`'s target-owner lookup, in particular) needs the owner and nothing
   *  else, and re-deriving it from a second lookup would defeat the point of this map. */
  planetById: Map<bigint, { x: number; y: number; level: number; galaxyId: bigint; ownerHex: string | null }>;
  /** "posX,posY" -> sun owner hex (null if unowned). For zoomed-out maps. */
  sunOwnerHexByPos: Map<string, string | null>;
  /** sun id -> grid position, owner hex and galaxy. Replaces the SDK's O(n) `find()`. */
  sunById: Map<bigint, { x: number; y: number; ownerHex: string | null; galaxyId: bigint }>;
  /** comet id -> its row, and "posX,posY" -> the same. Subscribed whole, so both are
   *  complete regardless of which chunks the viewport holds. A comet is NOT a planet row:
   *  nothing that walks `planet` will find one. */
  meteoriteById: Map<bigint, Meteorite>;
  meteoriteByPos: Map<string, Meteorite>;
  /**
   * "posX,posY" -> base, and base id -> base. Bases are subscribed whole, so both maps are
   * complete regardless of which chunks the viewport holds.
   *
   * A base is NOT a planet row: its garrison is in super-probes, it belongs to no galaxy,
   * and no tech applies to it. Nothing that walks `planet` will find one.
   */
  baseByPos: Map<string, Base>;
  baseById: Map<bigint, Base>;
  /** galaxy id -> black hole. A black hole's identity is the galaxy it sits in, and the
   *  table is subscribed whole, so this is complete regardless of viewport. Replaces the
   *  SDK's O(n) `find()` in the two draw passes that resolve a relay's black-hole target
   *  and in `movements.ts`'s target-owner lookup. */
  blackHoleById: Map<bigint, BlackHole>;
}

/** The two sections together, as the draw passes and input handlers consume them. */
export type DerivedData = PlayerData & BodyData;

/** The tech levels a preview can need for any player, mine or someone else's. */
export interface TechLevels {
  velocity: number;
  construction: number;
  conversion: number;
  defense: number;
  assault: number;
  navigation: number;
  terraforming: number;
}

export function buildPlayerData(conn: DbConnection, myIdentity: string): PlayerData {
  // Per-player upgrade levels, owner hex -> levels. One row per player, named columns rather
  // than the row-per-upgrade shape of `player_upgrade` — that table is still the server's
  // source of truth, but this is the shape the client subscribes to, because holding it for
  // every player is the point.
  // `toughness` is deliberately not carried: it only changes what a garrison has left
  // after holding, which no preview reports.
  const playerUpgrades = new Map<string, TechLevels>();
  for (const t of conn.db.player_tech.iter()) {
    playerUpgrades.set(hexOf(t.playerId), {
      velocity: t.velocity,
      construction: t.construction,
      conversion: t.conversion,
      defense: t.defense,
      assault: t.assault,
      navigation: t.navigation,
      terraforming: t.terraforming,
    });
  }

  // Player -> clan id, and clan id -> member set
  const playerClanMap = new Map<string, number>();
  const clanMemberSets = new Map<number, Set<string>>();
  for (const m of conn.db.clan_member2.iter()) {
    const hex = hexOf(m.playerId);
    const cid = Number(m.clanId);
    playerClanMap.set(hex, cid);
    let s = clanMemberSets.get(cid);
    if (!s) { s = new Set(); clanMemberSets.set(cid, s); }
    s.add(hex);
  }

  // My group (me + clanmates)
  const myGroup = new Set<string>([myIdentity]);
  const myClanId = playerClanMap.get(myIdentity);
  if (myClanId !== undefined) {
    const s = clanMemberSets.get(myClanId);
    if (s) for (const h of s) myGroup.add(h);
  }

  return { playerClanMap, playerUpgrades, clanMemberSets, myGroup };
}

export function buildBodyData(conn: DbConnection, players: PlayerData): BodyData {
  // Friendly suns: grouped per clan for clan members, and per owner for
  // clan-less players (so soloists still benefit from their own suns).
  const clanSuns = new Map<number, Array<{ x: number; y: number }>>();
  const soloSuns = new Map<string, Array<{ x: number; y: number }>>();
  const sunOwnerHexByPos = new Map<string, string | null>();
  const sunById = new Map<bigint, { x: number; y: number; ownerHex: string | null; galaxyId: bigint }>();
  for (const sun of conn.db.sun2.iter()) {
    const sunOwnerHex = hexOfOrNull(sun.ownerId);
    sunOwnerHexByPos.set(`${sun.positionX},${sun.positionY}`, sunOwnerHex);
    sunById.set(sun.sunId, { x: sun.positionX, y: sun.positionY, ownerHex: sunOwnerHex, galaxyId: sun.galaxyId });
    if (!sun.ownerId) continue;
    const ownerHex = hexOf(sun.ownerId);
    const sunOwnerClan = players.playerClanMap.get(ownerHex);
    if (sunOwnerClan !== undefined) {
      const arr = clanSuns.get(sunOwnerClan) || [];
      arr.push({ x: sun.positionX, y: sun.positionY });
      clanSuns.set(sunOwnerClan, arr);
    } else {
      const arr = soloSuns.get(ownerHex) || [];
      arr.push({ x: sun.positionX, y: sun.positionY });
      soloSuns.set(ownerHex, arr);
    }
  }

  // Position/owner lookup maps used by the zoomed-out strategic/logistics views
  // and by the selection/automation passes, which would otherwise call the SDK's
  // `find()` — a linear scan with a `deepEqual` per row — once per entity per frame.
  const planetOwnerHexByPos = new Map<string, string | null>();
  const planetById = new Map<bigint, { x: number; y: number; level: number; galaxyId: bigint; ownerHex: string | null }>();
  for (const p of conn.db.planet.iter()) {
    const ownerHex = hexOfOrNull(p.ownerId);
    planetOwnerHexByPos.set(`${p.positionX},${p.positionY}`, ownerHex);
    planetById.set(p.planetId, { x: p.positionX, y: p.positionY, level: p.level, galaxyId: p.galaxyId, ownerHex });
  }

  // Meteorites are subscribed whole, so this map is complete even for planets
  // outside the current chunk subscription.
  const meteoriteById = new Map<bigint, Meteorite>();
  const meteoriteByPos = new Map<string, Meteorite>();
  for (const m of conn.db.meteorite2.iter()) {
    meteoriteById.set(m.meteoriteId, m);
    meteoriteByPos.set(`${m.positionX},${m.positionY}`, m);
  }

  const baseByPos = new Map<string, Base>();
  const baseById = new Map<bigint, Base>();
  for (const b of conn.db.base.iter()) {
    baseByPos.set(`${b.positionX},${b.positionY}`, b);
    baseById.set(b.baseId, b);
  }

  const blackHoleById = new Map<bigint, BlackHole>();
  for (const bh of conn.db.black_hole.iter()) {
    blackHoleById.set(bh.galaxyId, bh);
  }

  return {
    clanSuns, soloSuns, planetOwnerHexByPos, planetById,
    sunOwnerHexByPos, sunById, meteoriteById, meteoriteByPos, baseByPos, baseById, blackHoleById,
  };
}

/**
 * A base's garrison right now, counting down from its last settled value.
 *
 * The server settles bases on the 30 s maintenance sweep, so the stored number trails
 * reality between sweeps. This mirrors `base_drain` so the count on the body ticks down
 * live, the way `computeProbes` does for a planet.
 *
 * Unlike a planet, a base drains whether or not it is owned: an unclaimed one is running
 * down too, which is what eventually clears its cell.
 */
export function baseSuperprobesNow(base: BaseLike, nowMs: number): number {
  const elapsed = Math.max(0, nowMs - Number(base.lastUpdateTick.toDate().getTime()));
  return baseDrain(base.superprobes, baseUpkeepPerTick(base.level), elapsed).remaining;
}

/** The fields of a base any of these helpers reads. */
export interface BaseLike {
  superprobes: number;
  level: number;
  lastUpdateTick: { toDate(): Date };
}

/**
 * Friendly suns whose radius confers a tech bonus to a planet owned by `ownerHex`.
 * Clan members share their clan's suns; clan-less players use their own suns.
 */
export function friendlySunsForOwner(
  derived: DerivedData,
  ownerHex: string,
): Array<{ x: number; y: number }> | undefined {
  const clanId = derived.playerClanMap.get(ownerHex);
  if (clanId !== undefined) return derived.clanSuns.get(clanId);
  return derived.soloSuns.get(ownerHex);
}

/**
 * Whether (x, y) sits inside the radius of a sun friendly to `ownerHex`. The single
 * gate on every tech bonus: outside a friendly sun's radius no upgrade does anything,
 * which is what the server's `pos_near_friendly_sun` enforces.
 */
export function nearFriendlySun(derived: DerivedData, ownerHex: string, x: number, y: number): boolean {
  const suns = friendlySunsForOwner(derived, ownerHex);
  if (!suns) return false;
  for (const s of suns) {
    const dx = x - s.x;
    const dy = y - s.y;
    if (dx * dx + dy * dy <= SUN_RADIUS * SUN_RADIUS) return true;
  }
  return false;
}

/**
 * Effective production interval and rate for a planet, derived from cached
 * upgrade/sun aggregates. Returns [interval, rate]; base values for unowned
 * planets or owners not near a friendly sun. The rate is always the base rate;
 * only the Construction upgrade (interval) varies near a friendly sun. A meteorite
 * produces nothing, mirroring the server's `effective_interval_and_rate`.
 */
export function effectiveStats(
  derived: DerivedData,
  planet: { planetId: bigint; positionX: number; positionY: number; level: number; ownerId: Identity | null | undefined },
): [number, number] {
  const base = productionPerTick(planet.level);
  const ownerHex = hexOfOrNull(planet.ownerId);
  if (!ownerHex || !nearFriendlySun(derived, ownerHex, planet.positionX, planet.positionY)) {
    return [PRODUCTION_INTERVAL_MS, base];
  }
  return [constructionInterval(derived.playerUpgrades.get(ownerHex)?.construction ?? 0), base];
}

/**
 * The circumstantial inputs every `launchSpec` rule takes for a source: whether the launch
 * point sits inside a friendly sun's radius, and the levels of the two techs that price a
 * send from it.
 *
 * Resolving them here, once, is what lets the attack menu, the drag preview and the
 * Command Center's fact builder all reach the same floors as the server's launch
 * reducers — they differ only in which pairing they then ask about.
 */
export function launchInputs(
  derived: DerivedData,
  body: { positionX: number; positionY: number; ownerId: Identity | null | undefined },
): { nearFriendlySun: boolean; conversionLevel: number; navigationLevel: number } {
  const ownerHex = hexOfOrNull(body.ownerId);
  if (!ownerHex || !nearFriendlySun(derived, ownerHex, body.positionX, body.positionY)) {
    return { nearFriendlySun: false, conversionLevel: 0, navigationLevel: 0 };
  }
  const levels = derived.playerUpgrades.get(ownerHex);
  return {
    nearFriendlySun: true,
    conversionLevel: levels?.conversion ?? 0,
    navigationLevel: levels?.navigation ?? 0,
  };
}

/**
 * The DEFENDER's Defense level for a planet under attack, mirroring the server's
 * `planet_near_friendly_sun` gate at arrival: the bonus counts only for an owned planet
 * inside the radius of a sun its own owner or one of their allies holds. 0 for a neutral
 * planet and for one out in the open, which is the same as no bonus.
 *
 * The counterpart of `launchInputs` for the far end of an attack. Suns have no equivalent:
 * the server's sun combat never reads a tech level.
 */
export function defenderDefenceLevel(
  derived: DerivedData,
  planet: { positionX: number; positionY: number; ownerId: Identity | null | undefined },
): number {
  const ownerHex = hexOfOrNull(planet.ownerId);
  if (!ownerHex || !nearFriendlySun(derived, ownerHex, planet.positionX, planet.positionY)) return 0;
  return derived.playerUpgrades.get(ownerHex)?.defense ?? 0;
}

/**
 * The ATTACKER's Assault level for a launch, mirroring the server's re-resolve on arrival:
 * the bonus counts only when the launch point sits inside the radius of a sun its own owner
 * or an ally holds. The mirror of `defenderDefenceLevel` at the near end of an attack.
 *
 * Suns have no equivalent, for the same reason: the server's sun combat reads no tech level.
 */
export function attackerAssaultLevel(
  derived: DerivedData,
  source: { positionX: number; positionY: number; ownerId: Identity | null | undefined },
): number {
  const ownerHex = hexOfOrNull(source.ownerId);
  if (!ownerHex || !nearFriendlySun(derived, ownerHex, source.positionX, source.positionY)) return 0;
  return derived.playerUpgrades.get(ownerHex)?.assault ?? 0;
}

/**
 * What each level costs on this planet, as a function of the level being left, mirroring the
 * server's `upgrade_cost_near`.
 *
 * The gate is the planet's own position, not the acting player's: a level is bought on the
 * planet, so it is that planet's sun that discounts it. Both circumstantial inputs are
 * resolved once and closed over, which is what makes the returned ladder valid for every
 * level this planet will ever buy: a planet does not move, so neither its proximity to a
 * friendly sun nor its owner's Terraforming level changes as it climbs. The server's own
 * climb hoists `planet_near_friendly_sun` out of its `while` for the same reason.
 *
 * The ladder is a function and not a number because the PRICE still moves with the level:
 * Terraforming takes a share off a base of 100 · level², so a discount that is
 * constant in percent is not constant in probes.
 */
export function upgradeCostLadder(
  derived: DerivedData,
  planet: { positionX: number; positionY: number; ownerId: Identity | null | undefined },
): (level: number) => number {
  const ownerHex = hexOfOrNull(planet.ownerId);
  if (!ownerHex || !nearFriendlySun(derived, ownerHex, planet.positionX, planet.positionY)) {
    return (level) => upgradeCost(level);
  }
  const terraforming = derived.playerUpgrades.get(ownerHex)?.terraforming ?? 0;
  return (level) => upgradeCostAtTerraforming(upgradeCost(level), terraforming);
}

/** What the NEXT level costs on this planet. One rung of `upgradeCostLadder`. */
export function effectiveUpgradeCost(
  derived: DerivedData,
  planet: { level: number; positionX: number; positionY: number; ownerId: Identity | null | undefined },
): number {
  return upgradeCostLadder(derived, planet)(planet.level);
}

/**
 * The border toll a launch from `source` actually pays, mirroring the server's
 * `toll_after_navigation`.
 *
 * Its own resolver rather than a third field on `launchInputs`, because the gate is not the
 * same one. `launchInputs` answers a question about CONVERSION, and a sun source is
 * deliberately excluded from that — it launches super-probes it already holds, so nothing
 * converts on the way out. A sun crossing a border pays the toll like anything else, and it
 * sits inside its own radius, so Navigation applies to it.
 *
 * `rawToll` comes from `crossLossPctFor`, and an unreachable border comes back unchanged;
 * see `tollAtNavigation`.
 */
export function launchToll(
  derived: DerivedData,
  source: { positionX: number; positionY: number; ownerId: Identity | null | undefined },
  rawToll: number,
): number {
  if (rawToll === 0 || rawToll >= UNREACHABLE_LOSS_PCT) return rawToll;
  const ownerHex = hexOfOrNull(source.ownerId);
  if (!ownerHex || !nearFriendlySun(derived, ownerHex, source.positionX, source.positionY)) {
    return rawToll;
  }
  return tollAtNavigation(rawToll, derived.playerUpgrades.get(ownerHex)?.navigation ?? 0);
}

/**
 * Probes one super-probe costs for a swarm launched from this planet, mirroring the
 * server's `superprobe_conversion_cost`. Thin wrapper over the spec, kept because the
 * arrival preview reads it directly.
 */
export function superProbeCost(
  derived: DerivedData,
  planet: { positionX: number; positionY: number; ownerId: Identity | null | undefined },
): number {
  const { nearFriendlySun: near, conversionLevel } = launchInputs(derived, planet);
  return unitCost("planet->sun", near, conversionLevel);
}

/**
 * Velocity travel-time multiplier for a launch, mirroring the server: the Velocity
 * upgrade (`1 + TECH_VELOCITY_PER_LEVEL·level`) applies whenever the launch point is near a friendly
 * sun, whether the swarm leaves from a planet or from the sun itself. Returns 1
 * otherwise.
 */
export function velocityMultiplier(
  derived: DerivedData,
  source: { positionX: number; positionY: number; ownerId: Identity | null | undefined },
): number {
  const ownerHex = hexOfOrNull(source.ownerId);
  if (!ownerHex || !nearFriendlySun(derived, ownerHex, source.positionX, source.positionY)) return 1;
  return 1 + TECH_VELOCITY_PER_LEVEL * (derived.playerUpgrades.get(ownerHex)?.velocity ?? 0);
}

