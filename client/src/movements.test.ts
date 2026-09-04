import { describe, it, expect } from "vitest";
import { classifyMovement, movementPosition } from "./movements";

describe("classifyMovement", () => {
  const me = "aa11";
  const ally = "bb22";
  const enemy = "cc33";
  const allyHexes = new Set([me, ally]);

  it("is a move when I send probes to my own body", () => {
    expect(classifyMovement(me, me, me, allyHexes)).toBe("move");
  });

  it("is support when I send probes to an ally's body", () => {
    expect(classifyMovement(me, ally, me, allyHexes)).toBe("support");
  });

  it("is an attack when I send probes at an enemy's body", () => {
    expect(classifyMovement(me, enemy, me, allyHexes)).toBe("attack");
  });

  it("is an attack when I send probes at an unowned body", () => {
    expect(classifyMovement(me, null, me, allyHexes)).toBe("attack");
  });

  it("is incoming support when an ally sends probes to my body", () => {
    expect(classifyMovement(ally, me, me, allyHexes)).toBe("incomingSupport");
  });

  it("is an incoming attack when an enemy sends probes at my body", () => {
    expect(classifyMovement(enemy, me, me, allyHexes)).toBe("incomingAttack");
  });

  it("is null when neither side involves me", () => {
    // An ally attacking (or reinforcing) someone else is not mine to track.
    expect(classifyMovement(ally, enemy, me, allyHexes)).toBeNull();
    expect(classifyMovement(enemy, ally, me, allyHexes)).toBeNull();
    expect(classifyMovement(enemy, null, me, allyHexes)).toBeNull();
  });
});

describe("movementPosition", () => {
  const base = { sourceX: 0, sourceY: 0, targetX: 100, targetY: 0, launchMs: 1000, arrivalMs: 2000 };

  it("sits at the source right after launch", () => {
    expect(movementPosition(base, 1000)).toEqual({ x: 0, y: 0 });
  });

  it("sits at the target on or after arrival", () => {
    expect(movementPosition(base, 2000)).toEqual({ x: 100, y: 0 });
    expect(movementPosition(base, 5000)).toEqual({ x: 100, y: 0 });
  });

  it("interpolates linearly mid-flight", () => {
    expect(movementPosition(base, 1500)).toEqual({ x: 50, y: 0 });
  });

  it("extrapolates past the source when now precedes launch", () => {
    // `now` here has to be `serverNow()` (see serverClock.ts), not `Date.now()` — the
    // Focus panel and FocusPanel.tsx's clock both already switched. This documents what
    // happens if a caller does not: the position runs backwards past the source, which is
    // the bug this file's `computeSwarmProgress` counterpart names explicitly.
    expect(movementPosition(base, 500)).toEqual({ x: -50, y: 0 });
  });
});
