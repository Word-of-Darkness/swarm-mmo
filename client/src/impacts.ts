// Arrival shockwaves: the flash a swarm makes when it lands on a planet, a sun or a
// black hole. The geometry is the same one the promo scenes use (public/scene.js), so
// the game and the landing page show the same thing.
//
// Pure, so the parts that are easy to get wrong — deciding that a swarm row actually
// arrived rather than scrolling out of the subscription, and keeping the animation
// bounded — are unit-testable without a canvas. GameCanvas owns the drawing.

/** One shockwave in flight. */
export interface Impact {
  /** Centre in world pixels: the body the swarm landed on. */
  x: number;
  y: number;
  /** That body's radius in world pixels. The whole shape is scaled off it. */
  r: number;
  /** The attacker, so the colour is resolved at draw time and follows a recolour. */
  ownerHex: string;
  /** Date.now() when it started. */
  start: number;
}

/** How long one shockwave plays. Matches IMPACT_TIME in public/scene.js. */
export const IMPACT_MS = 900;

/**
 * Most shockwaves on screen at once. A galaxy-wide exchange can land hundreds of
 * swarms in one server tick, and each one costs a radial gradient plus a ring of
 * sparks; past a couple of dozen they overlap into a wash anyway.
 */
export const MAX_IMPACTS = 24;

/**
 * How far before its arrival timestamp a vanished swarm still counts as arrived.
 *
 * `isArrivalDelete` is called with `serverNow()` (see `serverClock.ts`), not `Date.now()`,
 * so this no longer covers clock skew between the browser and the module host. What is
 * left is delivery and frame jitter: the row-delete message and the render loop that reads
 * it do not land in the same instant `serverNow()` crosses the arrival time. Kept small:
 * the wider this is, the more swarms that merely scrolled out of view during a pan would
 * flash as if they had landed.
 */
export const ARRIVAL_SLACK_MS = 400;

/**
 * Why a row left the client cache, from `ctx.event.tag`. "Reducer" and "Transaction"
 * are the server changing the world; the Subscribe/Unsubscribe variants are the
 * viewport window moving, which deletes rows for swarms that are still in flight.
 */
export type DeleteCause = "Reducer" | "Transaction" | "SubscribeApplied" | "UnsubscribeApplied" | "Error";

/**
 * Did this swarm land, or did its row just leave the client?
 *
 * Both halves are load-bearing. Without the cause, panning the camera flashes every
 * swarm that scrolls out of the window. Without the arrival time, a galaxy collapse
 * (which deletes in-flight swarms by reducer) flashes a landing for every swarm that
 * was still on its way.
 */
export function isArrivalDelete(cause: string, arrivalMs: number, now: number): boolean {
  if (cause !== "Reducer" && cause !== "Transaction") return false;
  return now >= arrivalMs - ARRIVAL_SLACK_MS;
}

/** Add a shockwave, dropping the oldest when the list is full. */
export function addImpact(list: Impact[], impact: Impact): void {
  if (list.length >= MAX_IMPACTS) list.splice(0, list.length - MAX_IMPACTS + 1);
  list.push(impact);
}

/** Drop finished shockwaves. Called every frame, including while zoomed out. */
export function pruneImpacts(list: Impact[], now: number): void {
  for (let i = list.length - 1; i >= 0; i--) {
    if (now - list[i].start >= IMPACT_MS) list.splice(i, 1);
  }
}

/** Progress through the animation, 0 at the landing and 1 when it is over. */
export function impactProgress(impact: Impact, now: number): number {
  return Math.min(1, Math.max(0, (now - impact.start) / IMPACT_MS));
}

/** The shape at progress `t`, in world pixels, scaled off the body radius `r`. */
export interface ImpactShape {
  /** Radius of the coloured flare behind the body. */
  flareR: number;
  /** Alpha of the flare at its centre, and at the 55% colour stop. */
  flareInner: number;
  flareMid: number;
  /** The expanding ring, in the attacker's colour. */
  ringR: number;
  ringWidth: number;
  ringAlpha: number;
  /** A white ring just inside it, which is what makes the edge read as a shock. */
  innerAlpha: number;
}

export function impactShape(r: number, t: number): ImpactShape {
  // Ease out: the ring leaves fast and settles, which is what makes it read as an
  // impact rather than a growing circle.
  const ease = 1 - (1 - t) * (1 - t);
  const ringR = r * (1.05 + 2.1 * ease);
  return {
    flareR: r * (1.15 + 0.9 * ease),
    flareInner: 0.85 * (1 - t * 0.6),
    flareMid: 0.3 * (1 - t * 0.6),
    ringR,
    ringWidth: 2 + 7 * (1 - ease),
    ringAlpha: 0.95 * (1 - ease * 0.5),
    innerAlpha: 0.55 * (1 - ease),
  };
}

/** Sparks thrown out in front of the body. */
export const IMPACT_SPARKS = 22;

export interface Spark {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

/**
 * The i-th spark, for i in [0, IMPACT_SPARKS). Deterministic rather than random:
 * every impact throws the same pattern, so nothing has to be stored per spark and
 * two impacts on the same body look alike.
 */
export function impactSpark(cx: number, cy: number, r: number, t: number, i: number): Spark {
  const ease = 1 - (1 - t) * (1 - t);
  const seed = i * 73.13;
  const angle = (seed % (Math.PI * 2)) + i * 0.29;
  // Each spark travels a different distance, so the ring of them has a ragged edge.
  const spread = 0.55 + ((seed * 0.37) % 1);
  const d = r * (1.1 + 2.4 * ease * spread);
  return {
    x: cx + Math.cos(angle) * d,
    y: cy + Math.sin(angle) * d,
    radius: 1 + 2.2 * (1 - ease),
    alpha: Math.max(0, (1 - ease * spread) * 0.9),
  };
}

/**
 * How far from the centre an impact reaches, for viewport culling.
 *
 * The sparks are what set this, not the ring: the ring stops at 3.15 r, while the
 * longest-throw spark travels 1.1 + 2.4 x 1.55 = 4.82 r. Culling on the ring alone
 * clipped the sparks off at the edge of the screen.
 */
export function impactReach(r: number): number {
  return r * 5;
}
