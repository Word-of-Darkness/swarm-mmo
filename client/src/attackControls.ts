// Attack-control descriptors: one per (source, target) combination, driving a single
// unified attack slider in GameCanvas. Each descriptor bundles the launch reducer,
// the automation set/clear/match reducers, the conversion floor (`minPayload`), and
// the threshold-dial config, so the four attack paths (planet→planet, planet→sun,
// sun→sun, sun→black-hole) share one open/send/auto/render code path.
//
// `minPayload` is the conversion floor: payloads convert 1000:1 into the next unit on
// arrival for tier-up attacks (planet→sun, sun→black-hole), and anything below one full
// unit is lost — so those need ≥ SUPERPROBE_COST / MEGAPROBE_COST to matter. Same-tier
// attacks (planet→planet, sun→sun) have a floor of 1.
import { DbConnection } from "./generated";
import { SUPERPROBE_COST, MEGAPROBE_COST } from "./constants";

export type SourceKind = "planet" | "sun";
export type TargetKind = "planet" | "sun" | "blackhole";

export interface AttackThresholdConfig {
  /** Whether the automation threshold is player-configurable (a dial is shown).
   *  Sun→sun relays fire immediately (threshold fixed at 1), so they are not. */
  configurable: boolean;
  min: number;
  max: number;
  /** Unit shown under the threshold dial (e.g. "probes", "super-probes"). */
  unit: string;
}

/** A matched automation whose source AND target line up with the current menu. */
export interface AutomationMatch {
  threshold: number;
}

export interface AttackDescriptor {
  key: string;
  sourceKind: SourceKind;
  targetKind: TargetKind;
  /** Conversion floor: a per-source payload below this contributes nothing on arrival. */
  minPayload: number;
  threshold: AttackThresholdConfig;
  /** Launch an immediate attack from one source at the target. */
  launch(conn: DbConnection, args: { sourceId: bigint; targetId: bigint; count: number }): void;
  /** The automation on `sourceId` IF it exists AND currently targets `targetId`; else undefined. */
  matchAutomation(conn: DbConnection, sourceId: bigint, targetId: bigint): AutomationMatch | undefined;
  /** Create/replace the automation from `sourceId` at `targetId`. */
  setAutomation(conn: DbConnection, args: { sourceId: bigint; targetId: bigint; threshold: number }): void;
  /** Remove any attack automation on `sourceId`. */
  clearAutomation(conn: DbConnection, sourceId: bigint): void;
}

const TIERED = { configurable: true, min: 1000, max: 100000 };

const planetPlanet: AttackDescriptor = {
  key: "planet->planet",
  sourceKind: "planet",
  targetKind: "planet",
  minPayload: 1,
  threshold: { configurable: true, min: 10, max: 1000, unit: "probes" },
  launch: (conn, { sourceId, targetId, count }) =>
    conn.reducers.launchSwarm({ sourcePlanetId: sourceId, targetPlanetId: targetId, probeCount: count }),
  matchAutomation: (conn, sourceId, targetId) => {
    const a = conn.db.attack_automation.sourcePlanetId.find(sourceId);
    return a && a.targetSunId === 0n && a.targetPlanetId === targetId ? { threshold: a.threshold } : undefined;
  },
  setAutomation: (conn, { sourceId, targetId, threshold }) =>
    conn.reducers.setAttackAutomation({ sourcePlanetId: sourceId, targetPlanetId: targetId, threshold }),
  clearAutomation: (conn, sourceId) => conn.reducers.clearAttackAutomation({ sourcePlanetId: sourceId }),
};

const planetSun: AttackDescriptor = {
  key: "planet->sun",
  sourceKind: "planet",
  targetKind: "sun",
  minPayload: SUPERPROBE_COST,
  threshold: { ...TIERED, unit: "probes" },
  launch: (conn, { sourceId, targetId, count }) =>
    conn.reducers.launchSwarmAtSun({ sourcePlanetId: sourceId, targetSunId: targetId, probeCount: count }),
  matchAutomation: (conn, sourceId, targetId) => {
    const a = conn.db.attack_automation.sourcePlanetId.find(sourceId);
    return a && a.targetSunId === targetId ? { threshold: a.threshold } : undefined;
  },
  setAutomation: (conn, { sourceId, targetId, threshold }) =>
    conn.reducers.setPlanetSunAttackAutomation({ sourcePlanetId: sourceId, targetSunId: targetId, threshold }),
  clearAutomation: (conn, sourceId) => conn.reducers.clearAttackAutomation({ sourcePlanetId: sourceId }),
};

const sunSun: AttackDescriptor = {
  key: "sun->sun",
  sourceKind: "sun",
  targetKind: "sun",
  minPayload: 1,
  // Sun→sun relays fire as soon as the garrison is non-empty, so no configurable dial.
  threshold: { configurable: false, min: 1000, max: 100000, unit: "super-probes" },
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
};

const sunBlackHole: AttackDescriptor = {
  key: "sun->blackhole",
  sourceKind: "sun",
  targetKind: "blackhole",
  minPayload: MEGAPROBE_COST,
  threshold: { ...TIERED, unit: "super-probes" },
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
};

export const ATTACK = {
  planetPlanet,
  planetSun,
  sunSun,
  sunBlackHole,
} as const;
