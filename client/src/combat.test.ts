import { describe, expect, it } from "vitest";

import { arrivingToCapture, assaultMultiplier, defenceMultiplier, effectiveDefence } from "./combat";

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

  it("accounts for Assault on a sun-boosted attacker", () => {
    // 100 defenders, Assault 100: 51 arriving weigh 102, which clears; 50 weigh exactly
    // 100, which ties and so holds.
    expect(arrivingToCapture(100, 0, 100)).toBe(51);
    // Both maxed cancels back to the undefended requirement.
    expect(arrivingToCapture(100, 100, 100)).toBe(101);
  });

  it("names a send that really does capture, at every level", () => {
    // The whole promise of the dial. Both sides round, so the closed form can land a probe
    // either side of the boundary: this asserts the answer wins and the one below it does
    // not, which is the property the walk in `arrivingToCapture` exists to guarantee.
    for (const garrison of [0, 1, 7, 99, 100, 101, 1000]) {
      for (const assault of [0, 1, 2, 33, 99, 100]) {
        const need = arrivingToCapture(garrison, 0, assault);
        const weigh = (n: number) => Math.round(n * assaultMultiplier(assault));
        expect(weigh(need), `garrison ${garrison}, assault ${assault}`).toBeGreaterThan(garrison);
        if (need > 1) {
          expect(weigh(need - 1), `garrison ${garrison}, assault ${assault}`).toBeLessThanOrEqual(
            garrison,
          );
        }
      }
    }
  });
});
