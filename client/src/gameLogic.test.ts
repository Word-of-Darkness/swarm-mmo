import { describe, it, expect } from "vitest";
import {
  computeProbes,
  swarmSpeedMultiplier,
  computeTravelTimeMs,
  formatTravelTime,
  computeSwarmProgress,
  computeSwarmHeadPosition,
  computeProductionFraction,
  computeSendCount,
  PRODUCTION_INTERVAL_MS,
} from "./gameLogic";
import { capacityForLevel, upgradeCost, radiusForLevel } from "./constants";

describe("computeProbes", () => {
  it("returns same count when no time elapsed", () => {
    expect(computeProbes(5, 1, true, 0)).toBe(5);
  });

  it("returns same count when less than one tick elapsed", () => {
    expect(computeProbes(5, 1, true, 30_000)).toBe(5);
  });

  it("produces one probe per tick", () => {
    expect(computeProbes(5, 1, true, PRODUCTION_INTERVAL_MS)).toBe(6);
  });

  it("caps at capacity", () => {
    // Level 1 cap = 10, start at 5, 20 ticks
    expect(computeProbes(5, 1, true, 20 * PRODUCTION_INTERVAL_MS)).toBe(10);
  });

  it("does not grow unowned planets", () => {
    expect(computeProbes(5, 1, false, 10 * PRODUCTION_INTERVAL_MS)).toBe(5);
  });

  it("persists over-capacity probes (no decay)", () => {
    // Level 1 cap=10, start at 15: stays at 15 no matter how many ticks.
    expect(computeProbes(15, 1, true, 3 * PRODUCTION_INTERVAL_MS)).toBe(15);
    expect(computeProbes(30, 1, true, 20 * PRODUCTION_INTERVAL_MS)).toBe(30);
  });

  it("handles level 3 capacity (40)", () => {
    expect(computeProbes(0, 3, true, 40 * PRODUCTION_INTERVAL_MS)).toBe(40);
  });

  it("matches server-side compute_production", () => {
    // Level 1, 5 probes, 5 ticks → exactly at cap
    expect(computeProbes(5, 1, true, 5 * PRODUCTION_INTERVAL_MS)).toBe(10);
  });

  it("uses custom interval for sun-boosted production", () => {
    // Half interval (30s) → 1 tick at 30s elapsed instead of 60s
    expect(computeProbes(5, 1, true, 30_000, 30_000)).toBe(6);
    // Still no tick at 29s with 30s interval
    expect(computeProbes(5, 1, true, 29_000, 30_000)).toBe(5);
  });

  it("uses custom effective capacity", () => {
    // Level 1 base cap=10, but effective cap=15
    // 20 ticks → caps at 15 instead of 10
    expect(computeProbes(5, 1, true, 20 * PRODUCTION_INTERVAL_MS, PRODUCTION_INTERVAL_MS, 15)).toBe(15);
  });

  it("persists over a custom effective capacity (no decay)", () => {
    // Over effective cap (20 probes, effective cap=15) → unchanged.
    expect(computeProbes(20, 1, true, 2 * PRODUCTION_INTERVAL_MS, PRODUCTION_INTERVAL_MS, 15)).toBe(20);
  });

  it("uses both custom interval and effective capacity together", () => {
    // 30s interval, cap=15, start at 10, 5 ticks (150s elapsed at 30s interval)
    expect(computeProbes(10, 1, true, 150_000, 30_000, 15)).toBe(15);
  });
});

describe("swarmSpeedMultiplier", () => {
  it("hits the design table at band edges (each ×10 halves speed)", () => {
    expect(swarmSpeedMultiplier(1)).toBeCloseTo(4.0, 2);
    expect(swarmSpeedMultiplier(10)).toBeCloseTo(2.0, 2);
    expect(swarmSpeedMultiplier(100)).toBeCloseTo(1.0, 2);
    expect(swarmSpeedMultiplier(1000)).toBeCloseTo(0.5, 2);
    expect(swarmSpeedMultiplier(10000)).toBeCloseTo(0.25, 2);
    expect(swarmSpeedMultiplier(100000)).toBeCloseTo(0.125, 2);
  });

  it("treats 0 probes like 1 (no divide-by-zero)", () => {
    expect(swarmSpeedMultiplier(0)).toBeCloseTo(4.0, 2);
  });
});

describe("computeTravelTimeMs", () => {
  // Relative tolerance: the exponent (0.30103) is only an approximation of log10(2).
  const within = (actual: number, expected: number) =>
    expect(Math.abs(actual - expected) / expected).toBeLessThan(0.001);

  it("is baseline distance×interval at 1× speed (100 probes)", () => {
    within(computeTravelTimeMs(10, 100), 10 * PRODUCTION_INTERVAL_MS);
  });

  it("is ~4× faster for a small swarm (1 probe)", () => {
    within(computeTravelTimeMs(10, 1), (10 * PRODUCTION_INTERVAL_MS) / 4);
  });

  it("is ~4× slower for a big swarm (10000 probes)", () => {
    within(computeTravelTimeMs(10, 10000), (10 * PRODUCTION_INTERVAL_MS) / 0.25);
  });
});

describe("formatTravelTime", () => {
  it("formats sub-hour as m:ss", () => {
    expect(formatTravelTime(90_000)).toBe("1:30");
    expect(formatTravelTime(5_000)).toBe("0:05");
  });

  it("formats hour-plus as h:mm:ss", () => {
    expect(formatTravelTime(3_661_000)).toBe("1:01:01");
  });
});

describe("computeSwarmProgress", () => {
  it("returns 0 at launch time", () => {
    expect(computeSwarmProgress(1000, 2000, 1000)).toBe(0);
  });

  it("returns 0.5 at midpoint", () => {
    expect(computeSwarmProgress(1000, 2000, 1500)).toBe(0.5);
  });

  it("returns 1 at arrival time", () => {
    expect(computeSwarmProgress(1000, 2000, 2000)).toBe(1);
  });

  it("caps at 1 after arrival", () => {
    expect(computeSwarmProgress(1000, 2000, 3000)).toBe(1);
  });

  it("returns 1 for zero-duration swarm", () => {
    expect(computeSwarmProgress(1000, 1000, 1000)).toBe(1);
  });
});

describe("computeSwarmHeadPosition", () => {
  it("returns source at progress 0", () => {
    const pos = computeSwarmHeadPosition(0, 0, 100, 100, 0);
    expect(pos.x).toBe(0);
    expect(pos.y).toBe(0);
  });

  it("returns target at progress 1", () => {
    const pos = computeSwarmHeadPosition(0, 0, 100, 100, 1);
    expect(pos.x).toBe(100);
    expect(pos.y).toBe(100);
  });

  it("returns midpoint at progress 0.5", () => {
    const pos = computeSwarmHeadPosition(0, 0, 100, 200, 0.5);
    expect(pos.x).toBe(50);
    expect(pos.y).toBe(100);
  });
});

describe("computeProductionFraction", () => {
  it("returns 0 at tick boundary", () => {
    expect(computeProductionFraction(PRODUCTION_INTERVAL_MS)).toBeCloseTo(0);
  });

  it("returns 0.5 at half interval", () => {
    expect(computeProductionFraction(PRODUCTION_INTERVAL_MS / 2)).toBeCloseTo(0.5);
  });

  it("caps at 1", () => {
    // Edge case: should never exceed 1
    expect(computeProductionFraction(PRODUCTION_INTERVAL_MS - 1)).toBeLessThanOrEqual(1);
  });
});

describe("computeSendCount", () => {
  it("computes percentage of max probes", () => {
    expect(computeSendCount(100, 50, 1)).toBe(50);
  });

  it("clamps to min probes", () => {
    expect(computeSendCount(10, 10, 5)).toBe(5);
  });

  it("100% returns max", () => {
    expect(computeSendCount(42, 100, 1)).toBe(42);
  });
});

describe("capacityForLevel (constants)", () => {
  it("level 0 returns 0", () => {
    expect(capacityForLevel(0)).toBe(0);
  });

  it("level 1 returns 10", () => {
    expect(capacityForLevel(1)).toBe(10);
  });

  it("level 2 returns 20", () => {
    expect(capacityForLevel(2)).toBe(20);
  });

  it("level 3 returns 40", () => {
    expect(capacityForLevel(3)).toBe(40);
  });

  it("level 10 returns 5120", () => {
    expect(capacityForLevel(10)).toBe(5120);
  });
});

describe("upgradeCost (constants)", () => {
  it("upgrade from level 1 costs capacity of level 1", () => {
    expect(upgradeCost(1)).toBe(capacityForLevel(1));
  });

  it("upgrade from level 9 costs capacity of level 9", () => {
    expect(upgradeCost(9)).toBe(capacityForLevel(9));
  });
});

describe("radiusForLevel (constants)", () => {
  it("level 1 returns minimum radius", () => {
    expect(radiusForLevel(1)).toBe(12);
  });

  it("higher levels return larger radius", () => {
    expect(radiusForLevel(5)).toBeGreaterThan(radiusForLevel(1));
    expect(radiusForLevel(10)).toBeGreaterThan(radiusForLevel(5));
  });
});
