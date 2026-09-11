import { DbConnection } from "./generated";
import { hexOf, hexOfOrNull } from "./identityHex";
import { getAllianceHexes } from "./dbHelpers";
import { computeSwarmProgress, computeSwarmHeadPosition } from "./gameLogic";

/**
 * How one in-flight swarm relates to the viewing player, mirroring the split the server
 * makes on arrival (`are_allied`, see `process_swarm_arrival`): a swarm reinforces an
 * allied or self-owned target and attacks anything else.
 *
 * `attack`/`move`/`support` are the player's own launches; `incomingSupport`/
 * `incomingAttack` are someone else's, arriving at the player. A swarm that involves
 * neither side (an ally's launch at another ally, or two enemies fighting each other) is
 * none of these — `classifyMovement` returns null and the Focus panel does not list it.
 */
export type MovementKind = "attack" | "move" | "support" | "incomingSupport" | "incomingAttack";

/**
 * Classify one swarm from the viewing player's perspective.
 *
 * `targetOwnerHex` is null for an unowned target, which counts as hostile — the same
 * rule the strategic map uses (`strategicRelationOf`: no owner is never "self" or "ally").
 * `allyHexes` is expected to already include `myIdentity` (as `getAllianceHexes` returns),
 * but this function does not rely on that: self is always checked first.
 */
export function classifyMovement(
  senderHex: string,
  targetOwnerHex: string | null,
  myIdentity: string,
  allyHexes: ReadonlySet<string>,
): MovementKind | null {
  if (senderHex === myIdentity) {
    if (targetOwnerHex === myIdentity) return "move";
    if (targetOwnerHex !== null && allyHexes.has(targetOwnerHex)) return "support";
    return "attack";
  }
  if (targetOwnerHex === myIdentity) {
    return allyHexes.has(senderHex) ? "incomingSupport" : "incomingAttack";
  }
  return null;
}

/**
 * Which of a `swarm` row's four target columns is the real one. `target_sun_id`,
 * `target_base_id` and `target_meteorite_id` are sentinel columns that default to 0, and
 * exactly one of the four is ever set — checked in the same order
 * `process_swarm_arrival` dispatches on server-side. Pure and exported so the priority
 * order itself is unit-testable without a live `DbConnection`: `collectMovements` needs
 * one to resolve the target's OWNER, but which table it looks in is decided here first.
 */
export function swarmTargetKind(s: {
  targetSunId: bigint;
  targetBaseId: bigint;
  targetMeteoriteId: bigint;
}): "sun" | "base" | "comet" | "planet" {
  if (s.targetSunId !== 0n) return "sun";
  if (s.targetBaseId !== 0n) return "base";
  if (s.targetMeteoriteId !== 0n) return "comet";
  return "planet";
}

/** The swarm's current position along its line, in grid units. */
export function movementPosition(
  m: { sourceX: number; sourceY: number; targetX: number; targetY: number; launchMs: number; arrivalMs: number },
  now: number,
): { x: number; y: number } {
  const progress = computeSwarmProgress(m.launchMs, m.arrivalMs, now);
  return computeSwarmHeadPosition(m.sourceX, m.sourceY, m.targetX, m.targetY, progress);
}

/** One row of the Focus panel's movement list. `table` plus `swarmId` is the unique key:
 *  `swarm` and `sun_swarm2` are separate auto-increment sequences, so ids collide across
 *  them. */
export interface Movement {
  table: "swarm" | "sunSwarm";
  swarmId: bigint;
  kind: MovementKind;
  senderHex: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  launchMs: number;
  arrivalMs: number;
  probes: number;
}

/**
 * Every in-flight swarm relevant to `myIdentity`: their own launches (attack/move/support)
 * and anything landing on their own bodies (incomingSupport/incomingAttack). Requires the
 * cache to already hold both the swarm's own row and its target body's row — see
 * `setFocusSubscription` for the queries that guarantee this while the panel is open.
 */
export function collectMovements(conn: DbConnection, myIdentity: string): Movement[] {
  const allyHexes = getAllianceHexes(conn, myIdentity);
  const out: Movement[] = [];

  for (const s of conn.db.swarm.iter()) {
    const senderHex = hexOf(s.ownerId);
    // Without `swarmTargetKind`, a base- or comet-bound swarm used to fall into the
    // planet lookup, resolve `planet_id = 0`, and be classified as if it had no target at
    // all: an own resupply read as an attack, and an enemy's attack on the target was
    // dropped rather than reported as incoming.
    const targetKind = swarmTargetKind(s);
    const targetOwnerHex =
      targetKind === "sun" ? hexOfOrNull(conn.db.sun2.sunId.find(s.targetSunId)?.ownerId) :
      targetKind === "base" ? hexOfOrNull(conn.db.base.baseId.find(s.targetBaseId)?.ownerId) :
      targetKind === "comet" ? hexOfOrNull(conn.db.meteorite2.meteoriteId.find(s.targetMeteoriteId)?.ownerId) :
      hexOfOrNull(conn.db.planet.planetId.find(s.targetPlanetId)?.ownerId);
    const kind = classifyMovement(senderHex, targetOwnerHex, myIdentity, allyHexes);
    if (!kind) continue;
    out.push({
      table: "swarm",
      swarmId: s.swarmId,
      kind,
      senderHex,
      sourceX: s.sourceX,
      sourceY: s.sourceY,
      targetX: s.targetX,
      targetY: s.targetY,
      launchMs: Number(s.launchTime.toMillis()),
      arrivalMs: Number(s.arrivalTime.toMillis()),
      probes: s.probeCount,
    });
  }

  for (const s of conn.db.sun_swarm2.iter()) {
    const senderHex = hexOf(s.ownerId);
    // A galaxy's black hole is keyed by its galaxy id, carried in `targetSunId` when
    // `targetBlackHole` is set — see the `SunSwarm.target_black_hole` field comment.
    const targetOwnerHex = s.targetBlackHole
      ? hexOfOrNull(conn.db.black_hole.galaxyId.find(s.targetSunId)?.ownerId)
      : hexOfOrNull(conn.db.sun2.sunId.find(s.targetSunId)?.ownerId);
    const kind = classifyMovement(senderHex, targetOwnerHex, myIdentity, allyHexes);
    if (!kind) continue;
    out.push({
      table: "sunSwarm",
      swarmId: s.swarmId,
      kind,
      senderHex,
      sourceX: s.sourceX,
      sourceY: s.sourceY,
      targetX: s.targetX,
      targetY: s.targetY,
      launchMs: Number(s.launchTime.toMillis()),
      arrivalMs: Number(s.arrivalTime.toMillis()),
      probes: s.probeCount,
    });
  }

  return out;
}
