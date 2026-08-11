// Attack-control descriptors: one per (source, target) combination, driving a single
// unified attack slider in GameCanvas. Each descriptor bundles the launch reducer,
// the automation set/clear/match reducers, the conversion floor (`minPayload`), and
// the threshold-dial config, so the four attack paths (planet→planet, planet→sun,
// sun→sun, sun→black-hole) share one open/send/auto/render code path.
//
// The conversion floor, the threshold range and what one arriving unit costs are NOT
// here: they vary by pairing and by the source's own circumstances (the Conversion tech
// discounts a planet→sun launch from inside a friendly sun's radius), so they live in
// launchSpec.ts, keyed on `key`, and are read per source. That is the same spec the
// server's launch reducers gate on.
import { DbConnection } from "./generated";
import { bulkKind, chunkBodies, type LaunchKind } from "./launchSpec";

export type SourceKind = "planet" | "sun";
export type TargetKind = "planet" | "sun" | "blackhole";

export interface AttackThresholdConfig {
  /** Whether the automation threshold is player-configurable (a dial is shown).
   *  Sun→sun relays fire immediately, so they are not. */
  configurable: boolean;
  /** Unit shown under the threshold dial (e.g. "probes", "super-probes"). */
  unit: string;
}

/** A matched automation whose source AND target line up with the current menu. */
export interface AutomationMatch {
  threshold: number;
}

/** One body of a bulk launch: a source and the payload computed for that source. */
export interface BulkLaunchSource {
  sourceId: bigint;
  count: number;
}

export interface AttackDescriptor {
  /** Also the pairing this descriptor launches at — `key` and `LaunchKind` are the same
   *  four strings, which is why the spec introduced no new vocabulary. */
  key: LaunchKind;
  sourceKind: SourceKind;
  targetKind: TargetKind;
  threshold: AttackThresholdConfig;
  /** Launch an immediate attack from one source at the target. */
  launch(conn: DbConnection, args: { sourceId: bigint; targetId: bigint; count: number }): void;
  /** The automation on `sourceId` IF it exists AND currently targets `targetId`; else undefined. */
  matchAutomation(conn: DbConnection, sourceId: bigint, targetId: bigint): AutomationMatch | undefined;
  /** Create/replace the automation from `sourceId` at `targetId`. */
  setAutomation(conn: DbConnection, args: { sourceId: bigint; targetId: bigint; threshold: number }): void;
  /** Remove any attack automation on `sourceId`. */
  clearAutomation(conn: DbConnection, sourceId: bigint): void;
  /** Launch from every source at one target. See `bulkCalls` for why these exist. */
  launchBulk(conn: DbConnection, args: { targetId: bigint; sources: BulkLaunchSource[] }): void;
  /** Point every source's automation at one target. */
  setAutomationBulk(
    conn: DbConnection,
    args: { targetId: bigint; sourceIds: bigint[]; threshold: number },
  ): void;
  /** Remove the attack automation on every source. */
  clearAutomationBulk(conn: DbConnection, sourceIds: bigint[]): void;
}

/**
 * The three bulk calls. A multi-select gesture used to fire one reducer per selected body,
 * which made an ordinary box-select indistinguishable from a script — and a selection is
 * uncapped, so the Command Center's "select the matches on the map" action could feed it
 * thousands. One call per gesture is what lets the server's burst-rate gate charge a
 * gesture one action instead of one per planet.
 *
 * Identical for all four pairings bar the wire discriminant, so this is built once and
 * spread into each descriptor rather than written out four times. Chunked at
 * `BULK_MAX_BODIES` because the server refuses more than that in one transaction.
 */
function bulkCalls(
  key: LaunchKind,
): Pick<AttackDescriptor, "launchBulk" | "setAutomationBulk" | "clearAutomationBulk"> {
  return {
    launchBulk: (conn, { targetId, sources }) => {
      for (const chunk of chunkBodies(sources)) {
        conn.reducers.launchSwarmBulk({
          kind: bulkKind(key),
          targetId,
          launches: chunk.map((s) => ({ sourceId: s.sourceId, probeCount: s.count })),
        });
      }
    },
    setAutomationBulk: (conn, { targetId, sourceIds, threshold }) => {
      for (const chunk of chunkBodies(sourceIds)) {
        conn.reducers.setRelayBulk({ kind: bulkKind(key), targetId, sourceIds: chunk, threshold });
      }
    },
    clearAutomationBulk: (conn, sourceIds) => {
      for (const chunk of chunkBodies(sourceIds)) {
        conn.reducers.clearRelayBulk({ kind: bulkKind(key), sourceIds: chunk });
      }
    },
  };
}

const planetPlanet: AttackDescriptor = {
  key: "planet->planet",
  sourceKind: "planet",
  targetKind: "planet",
  threshold: { configurable: true, unit: "probes" },
  launch: (conn, { sourceId, targetId, count }) =>
    conn.reducers.launchSwarm({ sourcePlanetId: sourceId, targetPlanetId: targetId, probeCount: count }),
  matchAutomation: (conn, sourceId, targetId) => {
    const a = conn.db.attack_automation.sourcePlanetId.find(sourceId);
    return a && a.targetSunId === 0n && a.targetPlanetId === targetId ? { threshold: a.threshold } : undefined;
  },
  setAutomation: (conn, { sourceId, targetId, threshold }) =>
    conn.reducers.setAttackAutomation({ sourcePlanetId: sourceId, targetPlanetId: targetId, threshold }),
  clearAutomation: (conn, sourceId) => conn.reducers.clearAttackAutomation({ sourcePlanetId: sourceId }),
  ...bulkCalls("planet->planet"),
};

const planetSun: AttackDescriptor = {
  key: "planet->sun",
  sourceKind: "planet",
  targetKind: "sun",
  threshold: { configurable: true, unit: "probes" },
  launch: (conn, { sourceId, targetId, count }) =>
    conn.reducers.launchSwarmAtSun({ sourcePlanetId: sourceId, targetSunId: targetId, probeCount: count }),
  matchAutomation: (conn, sourceId, targetId) => {
    const a = conn.db.attack_automation.sourcePlanetId.find(sourceId);
    return a && a.targetSunId === targetId ? { threshold: a.threshold } : undefined;
  },
  setAutomation: (conn, { sourceId, targetId, threshold }) =>
    conn.reducers.setPlanetSunAttackAutomation({ sourcePlanetId: sourceId, targetSunId: targetId, threshold }),
  clearAutomation: (conn, sourceId) => conn.reducers.clearAttackAutomation({ sourcePlanetId: sourceId }),
  ...bulkCalls("planet->sun"),
};

const sunSun: AttackDescriptor = {
  key: "sun->sun",
  sourceKind: "sun",
  targetKind: "sun",
  // Sun→sun relays fire as soon as the garrison is non-empty, so no configurable dial.
  threshold: { configurable: false, unit: "super-probes" },
  launch: (conn, { sourceId, targetId, count }) =>
    conn.reducers.launchSunSwarm({ sourceSunId: sourceId, targetSunId: targetId, probeCount: count }),
  matchAutomation: (conn, sourceId, targetId) => {
    const a = conn.db.sun_attack_automation.sourceSunId.find(sourceId);
    return a && !a.targetBlackHole && a.targetSunId === targetId ? { threshold: a.threshold } : undefined;
  },
  // Sun→sun automation ignores the threshold (fires at SUN_ATTACK_AUTO_THRESHOLD server-side).
  setAutomation: (conn, { sourceId, targetId }) =>
    conn.reducers.setSunAttackAutomation({ sourceSunId: sourceId, targetSunId: targetId }),
  clearAutomation: (conn, sourceId) => conn.reducers.clearSunAttackAutomation({ sourceSunId: sourceId }),
  ...bulkCalls("sun->sun"),
};

const sunBlackHole: AttackDescriptor = {
  key: "sun->blackhole",
  sourceKind: "sun",
  targetKind: "blackhole",
  threshold: { configurable: true, unit: "super-probes" },
  launch: (conn, { sourceId, targetId, count }) =>
    conn.reducers.launchSunSwarmAtBlackHole({ sourceSunId: sourceId, targetGalaxyId: targetId, probeCount: count }),
  matchAutomation: (conn, sourceId, targetId) => {
    // Black-hole relays store the target galaxy id in `targetSunId` with target_black_hole set.
    const a = conn.db.sun_attack_automation.sourceSunId.find(sourceId);
    return a && a.targetBlackHole && a.targetSunId === targetId ? { threshold: a.threshold } : undefined;
  },
  setAutomation: (conn, { sourceId, targetId, threshold }) =>
    conn.reducers.setSunBlackHoleAttackAutomation({ sourceSunId: sourceId, targetGalaxyId: targetId, threshold }),
  clearAutomation: (conn, sourceId) => conn.reducers.clearSunAttackAutomation({ sourceSunId: sourceId }),
  ...bulkCalls("sun->blackhole"),
};

export const ATTACK = {
  planetPlanet,
  planetSun,
  sunSun,
  sunBlackHole,
} as const;
