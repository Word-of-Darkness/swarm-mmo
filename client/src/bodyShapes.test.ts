import { describe, it, expect } from "vitest";
import { regularPolygonPoints, BASE_HEXAGON, COMET_OCTAGON } from "./bodyShapes";
import { PLANET_RADIUS } from "./constants";

describe("regularPolygonPoints", () => {
  it("returns one vertex per side, all at the given radius", () => {
    const pts = regularPolygonPoints(10, 6);
    expect(pts).toHaveLength(6);
    for (const p of pts) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 10);
    }
  });

  it("draws an edge at the top by default, not a vertex", () => {
    // No point should sit exactly on the vertical axis through the top (x === 0, y < 0);
    // the default rotation is chosen so an edge spans across it instead.
    const pts = regularPolygonPoints(10, 6);
    for (const p of pts) {
      if (p.y < 0) expect(Math.abs(p.x)).toBeGreaterThan(0.01);
    }
  });

  it("is inscribed in the circle of the same radius, never outside it", () => {
    // The whole reason a polygon body needs no wider hit region than the circle it
    // replaced: every vertex sits ON the circle, every edge strictly inside it.
    for (const sides of [5, 6, 8, 12]) {
      const pts = regularPolygonPoints(37, sides);
      for (const p of pts) {
        expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(37 + 1e-9);
      }
    }
  });

  it("honours an explicit rotation", () => {
    const pts = regularPolygonPoints(10, 4, 0);
    expect(pts[0].x).toBeCloseTo(10, 10);
    expect(pts[0].y).toBeCloseTo(0, 10);
  });
});

describe("the precomputed body outlines", () => {
  it("BASE_HEXAGON has six vertices at the planet radius", () => {
    expect(BASE_HEXAGON).toHaveLength(6);
    for (const p of BASE_HEXAGON) expect(Math.hypot(p.x, p.y)).toBeCloseTo(PLANET_RADIUS, 10);
  });

  it("COMET_OCTAGON has eight vertices at the planet radius", () => {
    expect(COMET_OCTAGON).toHaveLength(8);
    for (const p of COMET_OCTAGON) expect(Math.hypot(p.x, p.y)).toBeCloseTo(PLANET_RADIUS, 10);
  });
});
