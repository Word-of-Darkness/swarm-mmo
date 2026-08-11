import { describe, expect, it } from "vitest";

import { arrivingToCapture, defenceMultiplier, effectiveDefence, payloadToDeliver } from "./combat";
import { LAUNCH_KINDS, arrivingUnits, unitCost } from "./launchSpec";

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

describe("payloadToDeliver", () => {
  it("is the identity for a same-galaxy, same-tier launch", () => {
    // planet→planet inside one galaxy converts nothing and pays no toll.
    expect(payloadToDeliver(250, 1, false, 10_000)).toBe(250);
  });

  it("charges the conversion cost for a tier-up launch", () => {
    expect(payloadToDeliver(3, 100, false, 10_000)).toBe(300);
  });

  it("charges ten times over a galaxy border", () => {
    expect(payloadToDeliver(250, 1, true, 10_000)).toBe(2500);
  });

  it("returns null when the source cannot afford it", () => {
    expect(payloadToDeliver(250, 1, false, 249)).toBeNull();
    expect(payloadToDeliver(1, 100, true, 999)).toBeNull();
  });

  it("returns null for a requirement of nothing", () => {
    expect(payloadToDeliver(0, 1, false, 10_000)).toBeNull();
  });

  // The point of the correction loops: the inverse has to agree with the forward function
  // that the launch-spec fixture pins against the server, at every rounding boundary
  // rather than at the round numbers above.
  it("is the exact inverse of arrivingUnits", () => {
    for (const kind of LAUNCH_KINDS) {
      for (const cross of [false, true]) {
        for (const conversion of [0, 50, 100]) {
          const cost = unitCost(kind, true, conversion);
          for (const required of [1, 2, 3, 7, 99, 100, 101, 1234]) {
            const probes = payloadToDeliver(required, cost, cross, 10_000_000);
            expect(probes).not.toBeNull();
            const arriving = (p: number) => arrivingUnits(kind, true, conversion, cross, p);
            // Delivers what was asked...
            expect(arriving(probes!)).toBeGreaterThanOrEqual(required);
            // ...and is the smallest payload that does.
            expect(arriving(probes! - 1)).toBeLessThan(required);
          }
        }
      }
    }
  });
});
