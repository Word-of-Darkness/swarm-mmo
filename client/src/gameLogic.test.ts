import { describe, it, expect } from "vitest";
import {
  computeProbes,
  computeAttrition,
  computeRemainingProbes,
  canSwarmSurvive,
  computeSwarmProgress,
  computeSwarmHeadPosition,
  computeProductionFraction,
  computeMinProbes,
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

  it("decays over-capacity probes", () => {
    // Level 1 cap=10, start at 15, 3 ticks
    // Tick 1: rate = floor(14/10) = 1, count = 14
    // Tick 2: rate = floor(13/10) = 1, count = 13
    // Tick 3: rate = floor(12/10) = 1, count = 12
    expect(computeProbes(15, 1, true, 3 * PRODUCTION_INTERVAL_MS)).toBe(12);
  });

  it("decays faster when far over capacity", () => {
    // Level 1 cap=10, start at 30
    // rate = floor(29/10) = 2 → 28, floor(27/10)=2 → 26, etc.
    const result = computeProbes(30, 1, true, PRODUCTION_INTERVAL_MS);
    expect(result).toBe(28);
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

  it("decays to custom effective capacity", () => {
    // Over effective cap (20 probes, effective cap=15)
    // Tick 1: rate = floor(19/15) = 1, count = 19
    // Tick 2: rate = floor(18/15) = 1, count = 18
    expect(computeProbes(20, 1, true, 2 * PRODUCTION_INTERVAL_MS, PRODUCTION_INTERVAL_MS, 15)).toBe(18);
  });

  it("uses both custom interval and effective capacity together", () => {
    // 30s interval, cap=15, start at 10, 5 ticks (150s elapsed at 30s interval)
    expect(computeProbes(10, 1, true, 150_000, 30_000, 15)).toBe(15);
  });
});

describe("computeAttrition", () => {
  it("loses ~10%/unit at the top bracket", () => {
    // 100 probes, 1 gu → rate floor((100-1)/10)=9.
    expect(computeAttrition(100, 1.0)).toBe(9);
    // 20 probes, 1 gu → rate floor((20-1)/10)=1.
    expect(computeAttrition(20, 1.0)).toBe(1);
  });

  it("floors fractional distance to whole units", () => {
    expect(computeAttrition(100, 3.9)).toBe(computeAttrition(100, 3.0));
  });

  it("costs nothing at or below the cap", () => {
    expect(computeAttrition(10, 5.0)).toBe(0);
    expect(computeAttrition(7, 50.0)).toBe(0);
  });

  it("handles zero distance", () => {
    expect(computeAttrition(100, 0)).toBe(0);
  });
});

describe("computeRemainingProbes", () => {
  it("applies proportional attrition", () => {
    expect(computeRemainingProbes(100, 1.0)).toBe(91);
  });

  it("asymptotes toward the cap on long trips", () => {
    expect(computeRemainingProbes(1000, 50.0)).toBe(10);
  });

  it("leaves swarms at or below the cap untouched", () => {
    expect(computeRemainingProbes(10, 5.0)).toBe(10);
  });

  it("handles zero travel", () => {
    expect(computeRemainingProbes(100, 0)).toBe(100);
  });
});

describe("canSwarmSurvive", () => {
  it("any non-empty swarm always lands", () => {
    expect(canSwarmSurvive(1, 100.0)).toBe(true);
    expect(canSwarmSurvive(1000, 50.0)).toBe(true);
  });

  it("returns false for an empty swarm", () => {
    expect(canSwarmSurvive(0, 3.0)).toBe(false);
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

describe("computeMinProbes", () => {
  it("is always 1 (a single probe survives any distance)", () => {
    expect(computeMinProbes(3.0)).toBe(1);
    expect(computeMinProbes(0.5)).toBe(1);
    expect(computeMinProbes(100.0)).toBe(1);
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
