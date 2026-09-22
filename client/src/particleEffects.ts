import { PARTICLE_EFFECT_PRICE_CREDITS } from "./balance.generated";
import { withAlpha } from "./constants";

// Particle effect registry.
//
// Unlike an `Animation` (a whole particle pattern), a particle effect is a modifier layered
// on top of whichever style is equipped: it changes how the individual particles look or
// move, not the pattern they form. The UI selector (CosmeticsPanel) and the renderer
// (GameCanvas) both derive from `PARTICLE_EFFECTS`, and the server only validates the chosen
// id against the registry length (`PARTICLE_EFFECT_COUNT` in server/spacetimedb/src/lib.rs).
//
// To add a new effect: append one `{ id, label, price }` entry here (id = next index), bump
// `PARTICLE_EFFECT_COUNT` on the server, and add a case to `withParticleEffect` below.

export interface ParticleEffect {
  /** Matches the stored `Player.particleEffect` value (= index in `PARTICLE_EFFECTS`). */
  id: number;
  /** Shown in the particle effect selector. */
  label: string;
  /**
   * Credit price to buy this effect (must mirror server `particle_effect_price_credits`).
   * Omitted/0 for id 0 ("None"), which is free and never purchased.
   */
  price?: number;
}

export const PARTICLE_EFFECTS: ParticleEffect[] = [
  { id: 0, label: "None" },
  { id: 1, label: "Glow", price: PARTICLE_EFFECT_PRICE_CREDITS[1] },
  { id: 2, label: "Trail", price: PARTICLE_EFFECT_PRICE_CREDITS[2] },
  { id: 3, label: "Pulse", price: PARTICLE_EFFECT_PRICE_CREDITS[3] },
];

/** Resolve a stored particle effect id to its registry entry, falling back to "None". */
export function getParticleEffect(id: number): ParticleEffect {
  return PARTICLE_EFFECTS[id] ?? PARTICLE_EFFECTS[0];
}

/** Credit price of a particle effect. 0 = free. */
export function particleEffectPrice(id: number): number {
  return getParticleEffect(id).price ?? 0;
}

// --- Applying an effect ----------------------------------------------------------------

const GLOW_BLUR = 8;
const TRAIL_STEPS = 3;
const TRAIL_STEP_MS = 45;
const TRAIL_ALPHA = 0.4;
const PULSE_PERIOD_MS = 900;
const PULSE_AMPLITUDE = 0.12;

/**
 * Wrap a cosmetic animation draw call with the given particle effect. `draw(color, now)` must
 * re-render the equipped `Animation`'s `drawBody`/`drawTransit` for the given color and
 * timestamp, so effects can layer on top of any of the 6 styles without those styles knowing
 * about effects at all:
 *
 * - Glow sets the shadow the batched `Path2D` fills already read at draw time.
 * - Trail redraws the same (pure-function-of-`now`) style at a few earlier instants, each
 *   dimmed via `withAlpha`, since every style already accepts `color` as a plain fill colour.
 * - Pulse scales the canvas around the body/head centre before the single draw call.
 */
export function withParticleEffect(
  ctx: CanvasRenderingContext2D,
  effectId: number,
  cx: number,
  cy: number,
  color: string,
  now: number,
  draw: (color: string, now: number) => void,
): void {
  switch (effectId) {
    case 1: { // Glow
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = GLOW_BLUR;
      draw(color, now);
      ctx.restore();
      break;
    }
    case 2: { // Trail
      for (let i = TRAIL_STEPS; i >= 1; i--) {
        const alpha = TRAIL_ALPHA * (1 - i / (TRAIL_STEPS + 1));
        draw(withAlpha(color, alpha), now - i * TRAIL_STEP_MS);
      }
      draw(color, now);
      break;
    }
    case 3: { // Pulse
      const scale = 1 + Math.sin((now / PULSE_PERIOD_MS) * Math.PI * 2) * PULSE_AMPLITUDE;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
      draw(color, now);
      ctx.restore();
      break;
    }
    default:
      draw(color, now);
  }
}
