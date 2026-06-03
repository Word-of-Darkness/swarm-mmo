import { capacityForLevel } from "./constants";

const PRODUCTION_INTERVAL_MS = 60000;

/**
 * Client-side mirror of server apply_production logic.
 * Pure function: computes the current probe count for a planet based on
 * its stored state and elapsed time.
 * Accepts optional `intervalMs` and `effectiveCap` for sun-boosted planets.
 */
export function computeProbes(
  probeCount: number,
  level: number,
  hasOwner: boolean,
  elapsedMs: number,
  intervalMs: number = PRODUCTION_INTERVAL_MS,
  effectiveCap?: number,
): number {
  const cap = effectiveCap ?? capacityForLevel(level);
  let count = probeCount;
  if (count > cap) {
    // Over-capacity decay is upgrade-independent: it ticks on the fixed base
    // interval (never the Construction-shortened production interval) and its
    // rate depends only on how far over capacity we are.
    const decayTicks = Math.floor(elapsedMs / PRODUCTION_INTERVAL_MS);
    if (decayTicks > 0 && hasOwner) {
      for (let i = 0; i < decayTicks; i++) {
        if (count <= cap) break;
        const rate = Math.floor((count - 1) / cap);
        count = Math.max(cap, count - rate);
      }
    }
  } else if (hasOwner) {
    const fullTicks = Math.floor(elapsedMs / intervalMs);
    if (fullTicks > 0) count = Math.min(cap, count + fullTicks);
  }
  return count;
}

/**
 * Compute the probes lost to attrition over a given distance in grid units.
 * Mirrors server-side `compute_attrition`.
 */
export function computeAttrition(distGU: number): number {
  return Math.floor(distGU);
}

/**
 * Compute probes remaining after partial travel attrition.
 * Returns at least 1 (a swarm that reaches 0 is already removed server-side).
 */
export function computeRemainingProbes(probeCount: number, traveledGU: number): number {
  return Math.max(1, probeCount - computeAttrition(traveledGU));
}

/**
 * Check whether a swarm with `probeCount` can survive travel over `distGU`.
 * Mirrors server-side `can_swarm_survive`.
 */
export function canSwarmSurvive(probeCount: number, distGU: number): boolean {
  return probeCount > Math.floor(distGU);
}

/**
 * Compute travel progress [0, 1] for a swarm based on launch/arrival timestamps.
 */
export function computeSwarmProgress(launchMs: number, arrivalMs: number, now: number): number {
  const totalMs = arrivalMs - launchMs;
  if (totalMs <= 0) return 1;
  return Math.min(1, (now - launchMs) / totalMs);
}

/**
 * Compute the linear interpolation position of a swarm head.
 */
export function computeSwarmHeadPosition(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  progress: number
): { x: number; y: number } {
  return {
    x: sourceX + (targetX - sourceX) * progress,
    y: sourceY + (targetY - sourceY) * progress,
  };
}

/**
 * Compute the fractional production progress toward the next tick.
 * Used for the production clock arc animation.
 * Accepts an optional custom interval (for sun-boosted planets).
 */
export function computeProductionFraction(elapsedMs: number, intervalMs: number = PRODUCTION_INTERVAL_MS): number {
  return Math.min(1, (elapsedMs % intervalMs) / intervalMs);
}

/**
 * Compute the minimum probes needed to launch a swarm that survives to destination.
 */
export function computeMinProbes(distGU: number): number {
  return computeAttrition(distGU) + 1;
}

/**
 * Compute the probe count to send given a percentage of maxProbes,
 * clamped to at least minProbes.
 */
export function computeSendCount(maxProbes: number, percent: number, minProbes: number): number {
  return Math.max(minProbes, Math.floor((maxProbes * percent) / 100));
}

export { PRODUCTION_INTERVAL_MS };
