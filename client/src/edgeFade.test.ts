import { describe, it, expect } from "vitest";
import { edgeFadeState, edgeFadeMask, FADE_PX } from "./edgeFade";

describe("edgeFadeState", () => {
  it("has neither edge faded when everything fits", () => {
    expect(edgeFadeState(0, 300, 300)).toEqual({ left: false, right: false });
  });

  it("fades only the right edge at rest (scrollLeft 0, more content past it)", () => {
    expect(edgeFadeState(0, 600, 300)).toEqual({ left: false, right: true });
  });

  it("fades only the left edge once scrolled all the way to the end", () => {
    expect(edgeFadeState(300, 600, 300)).toEqual({ left: true, right: false });
  });

  it("fades both edges in the middle of a scroll", () => {
    expect(edgeFadeState(150, 600, 300)).toEqual({ left: true, right: true });
  });

  it("treats sub-pixel slack at either end as settled, not faded", () => {
    // Fractional layout can leave scrollLeft a hair short of its true maximum.
    expect(edgeFadeState(0.4, 600, 300)).toEqual({ left: false, right: true });
    expect(edgeFadeState(299.6, 600, 300)).toEqual({ left: true, right: false });
  });
});

describe("edgeFadeMask", () => {
  it("is undefined when neither edge is faded, so no mask is painted", () => {
    expect(edgeFadeMask(false, false)).toBeUndefined();
  });

  it("fades in from the left only", () => {
    expect(edgeFadeMask(true, false)).toBe(
      `linear-gradient(to right, transparent 0, black ${FADE_PX}px, black 100%)`,
    );
  });

  it("fades out toward the right only", () => {
    expect(edgeFadeMask(false, true)).toBe(
      `linear-gradient(to right, black 0, black calc(100% - ${FADE_PX}px), transparent 100%)`,
    );
  });

  it("fades both ends", () => {
    expect(edgeFadeMask(true, true)).toBe(
      `linear-gradient(to right, transparent 0, black ${FADE_PX}px, ` +
        `black calc(100% - ${FADE_PX}px), transparent 100%)`,
    );
  });
});
