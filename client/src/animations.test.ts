import { beforeAll, describe, expect, it } from "vitest";
import { ANIMATIONS } from "./animations";

/**
 * A `Path2D` that records nothing. The styles only ever build paths and hand them to the
 * context, so the geometry does not have to be real for a draw-call count to be.
 */
class FakePath {
  moveTo(): void {}
  lineTo(): void {}
  arc(): void {}
}

beforeAll(() => {
  (globalThis as Record<string, unknown>).Path2D = FakePath;
});

/** A context that counts the calls that actually cost something, and draws nothing. */
function countingCtx() {
  const counts = { fill: 0, stroke: 0 };
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    fill: () => { counts.fill++; },
    stroke: () => { counts.stroke++; },
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, counts };
}

function bodyCalls(id: number, count: number) {
  const { ctx, counts } = countingCtx();
  ANIMATIONS.find((a) => a.id === id)!.drawBody?.(ctx, 120, 120, 16, count, "#0ff", 12345);
  return counts;
}

function transitCalls(id: number, count: number) {
  const { ctx, counts } = countingCtx();
  ANIMATIONS.find((a) => a.id === id)!.drawTransit?.(ctx, 120, 120, count, "#0ff", 12345, true, 0.7);
  return counts;
}

const DRAWING = ANIMATIONS.filter((a) => a.drawBody || a.drawTransit).map((a) => [a.label, a.id] as const);

/** `ALPHA_STEPS` in animations.ts: the most fills one batched pass can issue. */
const MAX_FILLS = 16;
/** `DEPTH_STEPS` x the three rings a gyro halo draws on a body. */
const MAX_STROKES = 48;

/**
 * The property that keeps the cosmetic layer affordable: a style's cost is set by how many
 * opacity levels it uses, not by how many particles it draws. A large empire renders one
 * of these per owned body per frame, and the LOD gate in GameCanvas is sized on the
 * assumption that each is a handful of draw calls rather than one per particle.
 *
 * The caps are what a batched pass can reach; drawing per particle would exceed them
 * (60 fills for a firefly body, 44 for a V-formation, 66 strokes for a gyro halo), which
 * is what makes this a regression test rather than a restatement of the code.
 */
describe("cosmetic skins batch their particles", () => {
  it.each(DRAWING)("%s draws a bounded number of times on a body", (_label, id) => {
    const counts = bodyCalls(id, 20_000);
    expect(counts.fill).toBeLessThanOrEqual(MAX_FILLS);
    expect(counts.stroke).toBeLessThanOrEqual(MAX_STROKES);
  });

  it.each(DRAWING)("%s draws a bounded number of times on a swarm head", (_label, id) => {
    const counts = transitCalls(id, 20_000);
    expect(counts.fill).toBeLessThanOrEqual(MAX_FILLS);
    expect(counts.stroke).toBeLessThanOrEqual(MAX_STROKES);
  });

  it.each(DRAWING)("%s costs no more at 20k probes than the cap allows", (_label, id) => {
    // Particle counts are capped, so past saturation more probes must not cost more draws.
    expect(bodyCalls(id, 2_000_000)).toEqual(bodyCalls(id, 20_000));
  });

  it("leaves the context at full opacity", () => {
    for (const [, id] of DRAWING) {
      const { ctx } = countingCtx();
      ANIMATIONS.find((a) => a.id === id)!.drawBody?.(ctx, 120, 120, 16, 500, "#0ff", 1234);
      expect(ctx.globalAlpha, `style ${id} left globalAlpha changed`).toBe(1);
    }
  });
});
