import { describe, it, expect } from "vitest";
import { holdsNothing, type Holdings } from "./outOfBodies";

const NOTHING: Holdings = {
  planetCount: 0,
  sunCount: 0,
  ownsBlackHole: false,
  ownsBase: false,
  ownsComet: false,
};

describe("holdsNothing", () => {
  it("is true when every field is empty", () => {
    expect(holdsNothing(NOTHING)).toBe(true);
  });

  it("is false when null, meaning the data has not arrived yet", () => {
    expect(holdsNothing(null)).toBe(false);
  });

  it("is false with a planet", () => {
    expect(holdsNothing({ ...NOTHING, planetCount: 1 })).toBe(false);
  });

  it("is false with a sun", () => {
    expect(holdsNothing({ ...NOTHING, sunCount: 1 })).toBe(false);
  });

  it("is false with a black hole", () => {
    expect(holdsNothing({ ...NOTHING, ownsBlackHole: true })).toBe(false);
  });

  it("is false with a base", () => {
    expect(holdsNothing({ ...NOTHING, ownsBase: true })).toBe(false);
  });

  it("is false with a comet", () => {
    expect(holdsNothing({ ...NOTHING, ownsComet: true })).toBe(false);
  });
});
