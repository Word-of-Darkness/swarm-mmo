// What it takes to buy a planet its next level, and where a planet will be when a swarm
// gets there.
//
// Hand-written mirror of two server paths in server/spacetimedb/src/lib.rs: the greedy climb
// in `reschedule_planet_automation` (step 5) and the wake-up `schedule_automation` books for
// it. Holding C over a friendly planet draws a detent at the smallest send that funds its
// next level, so like the capture mark beside it these numbers are a promise made before the
// player commits a stockpile.
//
// Why the projection simulates the climb instead of only production: a quote a few probes
// short is covered by the target's own production within the minute, and the upgrade fires
// slightly late. A quote short by a whole LEVEL is short by cost(L+1) - cost(L), which is
// 500 probes between level 2 and 3 and 1,900 between 9 and 10, and the send simply becomes
// a reinforcement that sits there. So the level has to be right, and the level moves while
// the swarm is in the air.
//
// Everything here is pure. The two circumstantial ladders — what a level costs on this
// planet and what it produces at a level — arrive as closures, so the Terraforming gate in
// derivedData.ts and `productionPerTick` are never copied in here. The border toll and the
// tier conversion are not this module's business either: `payloadToDeliver` in launchSpec.ts
// inverts those, and it has a Rust twin to stay pinned against.
import { MAX_LEVEL } from "./constants";
import { computeProbes } from "./gameLogic";

/** A planet's growth over a window, in the server's own terms. */
export interface PlanetGrowth {
  level: number;
  probes: number;
  /** ms from the row's `last_update_tick` to the moment being projected to. */
  elapsedMs: number;
  /** Effective production interval. Construction only, so it does NOT move with the level. */
  intervalMs: number;
  /** Probes per interval at a level. `productionPerTick`, and it DOES move with the level. */
  rateAtLevel: (level: number) => number;
  /** What the level FROM `level` costs on this planet, Terraforming included. */
  costAtLevel: (level: number) => number;
  /** Whether an `upgrade_automation` row is running, i.e. whether those levels get bought. */
  autoUpgrade: boolean;
}

/**
 * The level and garrison a planet will be at after `elapsedMs`, every level the server would
 * have bought along the way included.
 *
 * Stepped level by level rather than tick by tick, and that is exact rather than an
 * approximation: `schedule_automation` books one wake-up per level, at exactly the tick the
 * garrison covers its cost (`probes_needed.div_ceil(rate)`), so a level boundary is the only
 * moment anything changes. Several levels in one pass is the same loop and comes up when the
 * cached row is behind, which is also what the server's greedy `while` is there for.
 *
 * The sub-interval remainder is carried across a level-up rather than reset: the server
 * writes the materialised `last_update_tick` back before it climbs, so a planet 30 seconds
 * into a minute stays 30 seconds into it.
 */
export function projectPlanetGrowth(g: PlanetGrowth): { level: number; probes: number } {
  const windowMs = Math.max(0, g.elapsedMs);
  let level = g.level;
  let probes = g.probes;
  // Whole intervals of the window already consumed by the levels bought below.
  let spentMs = 0;

  if (g.autoUpgrade && g.intervalMs > 0) {
    while (level < MAX_LEVEL) {
      const rate = g.rateAtLevel(level);
      const cost = g.costAtLevel(level);
      const deficit = cost - probes;
      // A body that produces nothing never reaches a cost it cannot already pay. Also the
      // loop's only exit that is not a level, so it cannot spin.
      if (deficit > 0 && rate <= 0) break;
      const ticks = deficit > 0 ? Math.ceil(deficit / rate) : 0;
      const fireAtMs = spentMs + ticks * g.intervalMs;
      // `>` and not `>=`: a level the planet can afford exactly at arrival is bought BEFORE
      // our payload is weighed. The arrival path adds the swarm and then calls
      // `reschedule_planet_automation`, so anything already payable is spent first. Do not
      // "fix" this to `>=` — quoting against the older level is the one error that does not
      // heal itself.
      if (fireAtMs > windowMs) break;
      probes = probes + ticks * rate - cost;
      level += 1;
      spentMs = fireAtMs;
    }
  }

  // Whatever is left of the window produces at the level the planet ends on. Through
  // `computeProbes` rather than inline arithmetic, so the whole-tick flooring and the
  // rate-0 case are the ones the rest of the client already agrees on.
  return {
    level,
    probes: computeProbes(probes, level, true, windowMs - spentMs, g.intervalMs, g.rateAtLevel(level)),
  };
}

/**
 * Units that must ARRIVE for a planet at `(level, probes)` to afford its next level, or null
 * when there is no next level to fund.
 *
 * Null at MAX_LEVEL, and null when the planet already covers the cost: there is nothing to
 * send, and the caller's cue to open the ordinary send dial instead. Deliberately not
 * promoted to the level after that — one press funds one level.
 */
export function arrivingToFundNextLevel(
  level: number,
  probes: number,
  costAtLevel: (level: number) => number,
): number | null {
  if (level >= MAX_LEVEL) return null;
  const deficit = costAtLevel(level) - probes;
  return deficit > 0 ? deficit : null;
}
