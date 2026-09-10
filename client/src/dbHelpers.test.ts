import { describe, it, expect } from "vitest";
import type { DbConnection } from "./generated";
import { nearestGalaxyId } from "./dbHelpers";

function connWithGalaxies(rows: { galaxyId: bigint; centerX: number; centerY: number }[]): DbConnection {
  return { db: { galaxy: { iter: () => rows } } } as unknown as DbConnection;
}

// Spaced well beyond GALAXY_MIN_SEPARATION, so these three sit as far apart as real ones do.
const GALAXIES = [
  { galaxyId: 1n, centerX: 0, centerY: 0 },
  { galaxyId: 2n, centerX: 3000, centerY: 0 },
  { galaxyId: 3n, centerX: 0, centerY: -2500 },
];

describe("nearestGalaxyId", () => {
  it("is null when no galaxy has loaded", () => {
    expect(nearestGalaxyId(connWithGalaxies([]), 0, 0)).toBe(null);
  });

  it("picks the galaxy a point sits inside", () => {
    expect(nearestGalaxyId(connWithGalaxies(GALAXIES), 100, -40)).toBe(1n);
    expect(nearestGalaxyId(connWithGalaxies(GALAXIES), 2950, 60)).toBe(2n);
  });

  it("still resolves a point in the void between two galaxies", () => {
    // Nowhere near any disk (GALAXY_RADIUS is 256), but closer to 2 than to 1.
    expect(nearestGalaxyId(connWithGalaxies(GALAXIES), 1800, 0)).toBe(2n);
    expect(nearestGalaxyId(connWithGalaxies(GALAXIES), 1200, 0)).toBe(1n);
  });

  it("measures in both axes, not just the nearer one", () => {
    expect(nearestGalaxyId(connWithGalaxies(GALAXIES), 0, -1400)).toBe(3n);
  });
});
