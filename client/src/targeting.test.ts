import { describe, it, expect } from "vitest";
import {
  dropVerdict,
  groupTargetAllowed,
  attackDescriptorFor,
  planetMenuControls,
} from "./targeting";
import { ATTACK } from "./attackControls";
import { MAX_LEVEL, upgradeCost } from "./constants";

describe("dropVerdict", () => {
  it("accepts a planet swarm at a planet or a sun", () => {
    expect(dropVerdict("planet", { kind: "planet", isSource: false }).ok).toBe(true);
    expect(dropVerdict("planet", { kind: "sun", isSource: false }).ok).toBe(true);
  });

  it("rejects a planet swarm at a black hole, with a reason", () => {
    const v = dropVerdict("planet", { kind: "blackhole", isSource: false });
    expect(v.ok).toBe(false);
    expect(v.reason).not.toBe("");
  });

  it("accepts a sun swarm at a sun or a black hole", () => {
    expect(dropVerdict("sun", { kind: "sun", isSource: false }).ok).toBe(true);
    expect(dropVerdict("sun", { kind: "blackhole", isSource: false }).ok).toBe(true);
  });

  it("rejects a sun swarm at a planet, with a reason", () => {
    const v = dropVerdict("sun", { kind: "planet", isSource: false });
    expect(v.ok).toBe(false);
    expect(v.reason).not.toBe("");
  });

  it("treats empty space and the source body as a silent cancel", () => {
    for (const kind of ["planet", "sun"] as const) {
      expect(dropVerdict(kind, null)).toEqual({ ok: false, reason: "" });
      expect(dropVerdict(kind, { kind, isSource: true })).toEqual({ ok: false, reason: "" });
    }
  });
});

describe("groupTargetAllowed", () => {
  const body = (kind: "planet" | "sun" | "blackhole") => ({ kind });

  it("sends a planet selection at any planet or sun, own and neutral included", () => {
    expect(groupTargetAllowed("planet", body("planet"))).toBe(true);
    expect(groupTargetAllowed("planet", body("sun"))).toBe(true);
  });

  it("sends a sun selection at any sun and at a black hole, own and neutral included", () => {
    expect(groupTargetAllowed("sun", body("sun"))).toBe(true);
    expect(groupTargetAllowed("sun", body("blackhole"))).toBe(true);
  });

  it("does not send a planet selection at a black hole, nor a sun selection at a planet", () => {
    expect(groupTargetAllowed("planet", body("blackhole"))).toBe(false);
    expect(groupTargetAllowed("sun", body("planet"))).toBe(false);
  });
});

describe("attackDescriptorFor", () => {
  it("maps every source/target pair to its descriptor", () => {
    expect(attackDescriptorFor("planet", "planet")).toBe(ATTACK.planetPlanet);
    expect(attackDescriptorFor("planet", "sun")).toBe(ATTACK.planetSun);
    expect(attackDescriptorFor("sun", "sun")).toBe(ATTACK.sunSun);
    expect(attackDescriptorFor("sun", "blackhole")).toBe(ATTACK.sunBlackHole);
  });

  it("returns null for the two pairs that have no attack", () => {
    expect(attackDescriptorFor("planet", "blackhole")).toBeNull();
    expect(attackDescriptorFor("sun", "planet")).toBeNull();
  });
});

// Which controls a click on your own planet offers. The radial menu only reads the live
// planet and hands the numbers here, so the rules are asserted without a canvas.
describe("planetMenuControls", () => {
  it("offers a live Upgrade to a planet that can afford its next level", () => {
    expect(planetMenuControls({ meteorite: false, level: 3, probes: upgradeCost(3) })).toEqual({
      showUpgrade: true,
      canUpgrade: true,
    });
  });

  it("still draws Upgrade, dead, when the probes are short", () => {
    expect(planetMenuControls({ meteorite: false, level: 3, probes: upgradeCost(3) - 1 })).toEqual({
      showUpgrade: true,
      canUpgrade: false,
    });
  });

  it("still draws Upgrade, dead, at max level", () => {
    expect(
      planetMenuControls({ meteorite: false, level: MAX_LEVEL, probes: Number.MAX_SAFE_INTEGER })
    ).toEqual({ showUpgrade: true, canUpgrade: false });
  });

  it("draws neither control on a meteorite, however many probes sit on it", () => {
    // The server refuses both reducers on a meteorite, so a greyed-out pair would only be
    // two buttons that never do anything.
    expect(
      planetMenuControls({ meteorite: true, level: 1, probes: Number.MAX_SAFE_INTEGER })
    ).toEqual({ showUpgrade: false, canUpgrade: false });
  });
});
