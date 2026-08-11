import { describe, it, expect } from "vitest";
import { MAX_LEVEL, PLANET_RADIUS } from "./constants";
import { GAUGE_UNLIT_ALPHA, PLANET_GAUGE, litOnlyRadius, planetGauge } from "./planetGauge";

const len = (t: { x0: number; y0: number; x1: number; y1: number }) =>
  Math.hypot(t.x1 - t.x0, t.y1 - t.y0);
const reach = (x: number, y: number) => Math.hypot(x, y);

describe("planetGauge", () => {
  const g = planetGauge(PLANET_RADIUS);

  it("has one slot per level", () => {
    expect(g.lit.length).toBe(MAX_LEVEL);
    expect(g.unlit.length).toBe(MAX_LEVEL);
  });

  // The slot order is the whole reading: a sign flip would fill anticlockwise and every
  // level below 10 would then name the wrong planet.
  it("starts at the top and fills clockwise", () => {
    expect(g.lit[0].x1).toBeCloseTo(0, 9);
    expect(g.lit[0].y1).toBeLessThan(0);
    expect(g.lit[1].x1).toBeGreaterThan(0);
    expect(g.lit[1].y1).toBeLessThan(0);
    const bottom = g.lit[MAX_LEVEL / 2];
    expect(bottom.x1).toBeCloseTo(0, 9);
    expect(bottom.y1).toBeGreaterThan(0);
  });

  it("spaces the slots evenly", () => {
    for (let i = 0; i < MAX_LEVEL; i++) {
      const expected = -Math.PI / 2 + (i / MAX_LEVEL) * Math.PI * 2;
      const actual = Math.atan2(g.lit[i].y1, g.lit[i].x1);
      // atan2 wraps at PI, so compare the directions rather than the angles.
      expect(Math.cos(actual)).toBeCloseTo(Math.cos(expected), 9);
      expect(Math.sin(actual)).toBeCloseTo(Math.sin(expected), 9);
    }
  });

  it("ends every tick just inside the outline", () => {
    for (const t of [...g.lit, ...g.unlit]) {
      expect(reach(t.x1, t.y1)).toBeCloseTo(PLANET_RADIUS - 1.5, 9);
    }
  });

  it("grows inward from the rim", () => {
    for (const t of [...g.lit, ...g.unlit]) {
      expect(reach(t.x0, t.y0)).toBeLessThan(reach(t.x1, t.y1));
    }
  });

  it("makes an unlit tick half a lit one on the same ray", () => {
    for (let i = 0; i < MAX_LEVEL; i++) {
      expect(len(g.lit[i])).toBeCloseTo(Math.max(4, PLANET_RADIUS * 0.24), 9);
      expect(len(g.unlit[i])).toBeCloseTo(len(g.lit[i]) / 2, 9);
      expect(g.unlit[i].x1).toBeCloseTo(g.lit[i].x1, 9);
      expect(g.unlit[i].y1).toBeCloseTo(g.lit[i].y1, 9);
    }
  });

  // The cap has to land on the outline, not outside the body. This is what fails if the
  // width goes up or the 1.5 px inset goes away.
  it("keeps the round cap inside the body", () => {
    for (const t of g.lit) {
      expect(reach(t.x1, t.y1) + g.lineWidth / 2).toBeLessThanOrEqual(PLANET_RADIUS + 0.75);
    }
  });

  // Neither floor binds at 38 px. They are here so the gauge still reads if it is ever
  // drawn on something small, which is the only reason to keep the radius a parameter.
  it("floors the length and the width on a small body", () => {
    const small = planetGauge(10);
    expect(len(small.lit[0])).toBeCloseTo(4, 9);
    expect(small.lineWidth).toBeCloseTo(1.8, 9);
  });

  it("builds the shipped gauge at the planet radius", () => {
    expect(PLANET_GAUGE.lineWidth).toBeCloseTo(Math.max(1.8, PLANET_RADIUS * 0.085), 9);
    expect(PLANET_GAUGE.unlitAlpha).toBe(GAUGE_UNLIT_ALPHA);
    expect(reach(PLANET_GAUGE.lit[0].x1, PLANET_GAUGE.lit[0].y1)).toBeCloseTo(PLANET_RADIUS - 1.5, 9);
  });

  // The contract the Playwright gauge test rests on: at this radius a lit tick paints and
  // an unlit one has not started, so sampling here counts the lit slots.
  it("puts litOnlyRadius where only a lit tick paints", () => {
    const r = litOnlyRadius(PLANET_GAUGE);
    expect(r).toBeGreaterThan(reach(PLANET_GAUGE.lit[0].x0, PLANET_GAUGE.lit[0].y0));
    expect(r).toBeLessThan(
      reach(PLANET_GAUGE.unlit[0].x0, PLANET_GAUGE.unlit[0].y0) - PLANET_GAUGE.lineWidth / 2,
    );
  });
});
