import { productionPerTick, GALAXY_RADIUS } from "./constants";

const PRODUCTION_INTERVAL_MS = 60000;

/**
 * Client-side mirror of server apply_production logic.
 * Pure function: computes the current probe count for a planet based on
 * its stored state and elapsed time.
 * There is no capacity — an owned planet gains `rate` probes per interval without
 * bound. Accepts optional `intervalMs` and `effectiveRate` for sun-boosted planets.
 */
export function computeProbes(
  probeCount: number,
  level: number,
  hasOwner: boolean,
  elapsedMs: number,
  intervalMs: number = PRODUCTION_INTERVAL_MS,
  effectiveRate?: number,
): number {
  const rate = effectiveRate ?? productionPerTick(level);
  let count = probeCount;
  // No decay, no cap: gain `rate` probes per elapsed interval (mirrors server
  // `compute_production_with_interval`).
  if (hasOwner && rate > 0) {
    const fullTicks = Math.floor(elapsedMs / intervalMs);
    if (fullTicks > 0) count = count + fullTicks * rate;
  }
  return count;
}

/**
 * Speed multiplier for a swarm based on the source's distance from the galaxy
 * center (0,0): linear from 0.25× at the core to 4× at the rim (GALAXY_RADIUS).
 * Independent of swarm size. Mirrors server-side `swarm_speed_multiplier`.
 */
export function swarmSpeedMultiplier(sourceX: number, sourceY: number): number {
  const dist = Math.sqrt(sourceX * sourceX + sourceY * sourceY);
  const frac = Math.min(1, Math.max(0, dist / GALAXY_RADIUS));
  return 0.25 + 3.75 * frac;
}

/**
 * Travel time in ms for a swarm launched from (`sourceX`, `sourceY`) over `distGU`
 * grid units. Baseline is `distGU · PRODUCTION_INTERVAL_MS` (1 tile = 60 s); the
 * distance-from-center speed multiplier divides that (rim fast, core slow). Client-side
 * preview only — the server `arrival_time` is authoritative.
 */
export function computeTravelTimeMs(distGU: number, sourceX: number, sourceY: number): number {
  return (distGU * PRODUCTION_INTERVAL_MS) / swarmSpeedMultiplier(sourceX, sourceY);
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
