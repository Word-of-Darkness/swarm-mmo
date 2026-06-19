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
  // No decay: over-capacity counts persist. Only produce while strictly below cap
  // (mirrors server `compute_production_with_interval`).
  if (hasOwner && count < cap) {
    const fullTicks = Math.floor(elapsedMs / intervalMs);
    if (fullTicks > 0) count = Math.min(cap, count + fullTicks);
  }
  return count;
}

/**
 * Speed multiplier for a swarm based on its size: a power law where each ×10 in
 * probe count halves the speed (4·n^(-log10 2), i.e. n=1→4×, 10→2×, 100→1× baseline,
 * 1'000→0.5×, 10'000→0.25×). Mirrors server-side `swarm_speed_multiplier`.
 */
export function swarmSpeedMultiplier(probeCount: number): number {
  return 4 * Math.pow(Math.max(1, probeCount), -0.30103);
}

/**
 * Travel time in ms for a swarm of `probeCount` over `distGU` grid units.
 * Baseline (1×) is `distGU · PRODUCTION_INTERVAL_MS` (1 tile = 60 s); larger swarms
 * are slower. Client-side preview only — the server `arrival_time` is authoritative.
 */
export function computeTravelTimeMs(distGU: number, probeCount: number): number {
  return (distGU * PRODUCTION_INTERVAL_MS) / swarmSpeedMultiplier(probeCount);
}

/**
 * Format a travel time (ms) as `m:ss`, or `h:mm:ss` once past an hour.
 */
export function formatTravelTime(ms: number): string {
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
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
 * Compute the probe count to send given a percentage of maxProbes,
 * clamped to at least minProbes.
 */
export function computeSendCount(maxProbes: number, percent: number, minProbes: number): number {
  return Math.max(minProbes, Math.floor((maxProbes * percent) / 100));
}

export { PRODUCTION_INTERVAL_MS };
