import { describe, it, expect } from "vitest";
import { ServiceHealth } from "./serviceHealth";

describe("ServiceHealth", () => {
  it("does not trip on a single timeout", () => {
    const health = new ServiceHealth(60_000);
    expect(health.recordTimeout(0)).toBe(false);
  });

  it("trips on a second timeout within the window", () => {
    const health = new ServiceHealth(60_000);
    expect(health.recordTimeout(0)).toBe(false);
    expect(health.recordTimeout(30_000)).toBe(true);
  });

  it("does not trip when the second timeout falls outside the window", () => {
    // Two unrelated slow calls, far apart, is not evidence of a dead socket.
    const health = new ServiceHealth(60_000);
    expect(health.recordTimeout(0)).toBe(false);
    expect(health.recordTimeout(60_001)).toBe(false);
  });

  it("a success resets the count, so a later timeout starts over", () => {
    const health = new ServiceHealth(60_000);
    expect(health.recordTimeout(0)).toBe(false);
    health.recordSuccess();
    expect(health.recordTimeout(30_000)).toBe(false);
  });

  it("keeps tripping on every second timeout after a reset", () => {
    const health = new ServiceHealth(60_000);
    expect(health.recordTimeout(0)).toBe(false);
    expect(health.recordTimeout(10_000)).toBe(true);
    health.recordSuccess();
    expect(health.recordTimeout(20_000)).toBe(false);
    expect(health.recordTimeout(25_000)).toBe(true);
  });
});
