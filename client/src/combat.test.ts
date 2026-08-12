import { describe, expect, it } from "vitest";

import { arrivingToCapture, defenceMultiplier, effectiveDefence } from "./combat";

describe("effectiveDefence", () => {
  it("leaves the garrison alone at level 0", () => {
    expect(effectiveDefence(1000, 0)).toBe(1000);
  });

  it("doubles it at level 100, the cap the tech table shows", () => {
    expect(effectiveDefence(1000, 100)).toBe(2000);
  });

  it("rounds half away from zero, matching Rust's f64::round", () => {
    // 50 · 1.01 = 50.5. Rust rounds to 51; Math.round agrees for positive values, and a
    // garrison is never negative.
    expect(effectiveDefence(50, 1)).toBe(51);
  });

  it("keeps the multiplier in step with the Defense tech's own wording", () => {
    // TechPanel prints (1 + 0.01·level).toFixed(2) as the player-facing number.
    expect(defenceMultiplier(37)).toBeCloseTo(1.37, 10);
  });
});

describe("arrivingToCapture", () => {
  // The server captures on `arriving > effective_def`, so the requirement is one more.
  // These mirror the Rust unit tests around resolve_combat / resolve_planet_combat.
  it("needs one probe against an empty garrison", () => {
    expect(arrivingToCapture(0, 0)).toBe(1);
  });

  it("needs one more than an undefended garrison", () => {
    expect(arrivingToCapture(5, 0)).toBe(6);
  });

  it("beats a tie, which the server gives to the defender", () => {
    // 5 v 5 holds with 0 left, so 5 is not enough.
    expect(arrivingToCapture(5, 0)).toBeGreaterThan(5);
  });

  it("accounts for Defense on a sun-boosted defender", () => {
    expect(arrivingToCapture(100, 100)).toBe(201);
    expect(arrivingToCapture(101, 1)).toBe(103);
  });
});
