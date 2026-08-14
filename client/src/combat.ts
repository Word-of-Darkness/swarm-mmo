// What it takes to capture a body, and what that costs at the source.
//
// Hand-written mirror of the win condition in server/spacetimedb/src/lib.rs
// (`resolve_combat` and `resolve_planet_combat`). The attack dial draws a detent at the
// smallest send that takes the target, so these numbers are a promise made to the player
// before they commit a stockpile: they have to be the server's numbers, not an estimate.
//
// Scope, deliberately narrow: this answers "does one arriving swarm take the body", which
// is the only question a single-source launch asks. It does NOT model a sequence of
// landings. Several swarms resolve as separate battles and Toughness refunds part of the
// defender's losses on every hold, so a summed arriving count can clear the garrison on
// paper and still lose — garrison 1000 with Toughness 100 holds against two swarms of 600,
// recovering to 700 in between. The dial hides the detent for a multi-source selection
// rather than pretend otherwise.
//
import { TECH_DEFENCE_PER_LEVEL } from "./balance.generated";

// Toughness is absent here for the same reason: a single landing either wins or holds, and
// Toughness only changes the garrison left over after a hold.
/**
 * How much the Defense tech multiplies a garrison by for the win/loss decision. Applies
 * only to an owned planet inside the radius of a sun its own owner or their ally holds;
 * everywhere else — a neutral planet, a planet out in the open, and every sun — the level
 * is 0 and this is 1.
 */
export function defenceMultiplier(defenseLevel: number): number {
  return 1 + TECH_DEFENCE_PER_LEVEL * defenseLevel;
}

/** The garrison the attacker actually has to out-number. Rust rounds half away from zero;
 *  so does `Math.round` for the non-negative values a garrison can take. */
export function effectiveDefence(garrison: number, defenseLevel: number): number {
  return Math.round(garrison * defenceMultiplier(defenseLevel));
}

/**
 * Arriving units needed to take the body. The server captures on a strict `>`, so a send
 * that exactly matches the effective garrison leaves the defender holding with nothing —
 * hence the +1.
 */
export function arrivingToCapture(garrison: number, defenseLevel: number): number {
  return effectiveDefence(garrison, defenseLevel) + 1;
}

// The payload the capture detent pays is `payloadToDeliver` in launchSpec.ts: it is the
// inverse of `arrivingUnits` and has a server twin to stay pinned against, which is where
// the mirrored launch rules live.
