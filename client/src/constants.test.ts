import { describe, it, expect } from "vitest";
import { zoomedOutBodySize, GRID_UNIT, GALAXY_VIEW_ZOOM, GALAXY_ENTITY_MIN_PX, MIN_ZOOM } from "./constants";

// The world-space square a sun/black hole draws as on the zoomed-out map, and the same
// size hit-testing (findSunAt/findBlackHoleAt in GameCanvas) reads for its click radius.
// A mismatch here means a body visible on the minimap is not clickable, or vice versa.
describe("zoomedOutBodySize", () => {
  const constantSize = GRID_UNIT * 0.92;

  it("is the flat GRID_UNIT-based size above the galaxy-cluster threshold", () => {
    expect(zoomedOutBodySize(GALAXY_VIEW_ZOOM)).toBeCloseTo(constantSize);
    expect(zoomedOutBodySize(1)).toBeCloseTo(constantSize);
  });

  it("stays continuous just below the threshold, where the per-pixel floor has not yet overtaken it", () => {
    // GALAXY_ENTITY_MIN_PX / zoom only exceeds the flat size once zoom drops below
    // GALAXY_ENTITY_MIN_PX / constantSize, which is well under GALAXY_VIEW_ZOOM.
    const justBelow = GALAXY_VIEW_ZOOM - 0.0001;
    expect(zoomedOutBodySize(justBelow)).toBeCloseTo(constantSize);
  });

  it("floors to GALAXY_ENTITY_MIN_PX screen pixels far enough out", () => {
    const size = zoomedOutBodySize(MIN_ZOOM);
    expect(size).toBeCloseTo(GALAXY_ENTITY_MIN_PX / MIN_ZOOM);
    expect(size).toBeGreaterThan(constantSize);
  });

  it("never drops below the flat size, at any zoom", () => {
    for (const zoom of [MIN_ZOOM, 0.001, 0.01, GALAXY_VIEW_ZOOM, 0.1, 1, 5]) {
      expect(zoomedOutBodySize(zoom)).toBeGreaterThanOrEqual(constantSize - 1e-9);
    }
  });
});
