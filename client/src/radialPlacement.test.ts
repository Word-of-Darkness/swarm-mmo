import { describe, it, expect } from "vitest";
import { clampRingCenter } from "./radialPlacement";

// The radial menu's ring: radius 72, 52px buttons, 8px of air.
const MENU_EDGE = 72 + 26 + 8;
// The attack dial's: radius 92 plus the 36px grab band.
const DIAL_EDGE = 92 + 36;
const W = 390; // a phone in portrait
const H = 844;

describe("clampRingCenter", () => {
  it("leaves a ring that already fits where it was opened", () => {
    expect(clampRingCenter(195, 400, MENU_EDGE, W, H)).toEqual({ x: 195, y: 400 });
  });

  it("pulls a ring in from each edge", () => {
    expect(clampRingCenter(4, 400, MENU_EDGE, W, H).x).toBe(MENU_EDGE);
    expect(clampRingCenter(386, 400, MENU_EDGE, W, H).x).toBe(W - MENU_EDGE);
    expect(clampRingCenter(195, 10, MENU_EDGE, W, H).y).toBe(MENU_EDGE);
    expect(clampRingCenter(195, 840, MENU_EDGE, W, H).y).toBe(H - MENU_EDGE);
  });

  it("pulls a corner in on both axes at once", () => {
    // A planet tapped in the bottom-right corner: the old placement put three of four
    // buttons off-screen.
    expect(clampRingCenter(388, 842, MENU_EDGE, W, H)).toEqual({
      x: W - MENU_EDGE,
      y: H - MENU_EDGE,
    });
  });

  it("centres a ring too wide for the viewport rather than picking an edge", () => {
    // The dial is 256px across; a 200px-wide window fits it on neither side.
    expect(clampRingCenter(10, 400, DIAL_EDGE, 200, H).x).toBe(100);
    expect(clampRingCenter(190, 400, DIAL_EDGE, 200, H).x).toBe(100);
  });

  it("clamps each axis independently", () => {
    // Wider than the viewport, taller than the ring: x centres, y clamps.
    const { x, y } = clampRingCenter(10, 5, DIAL_EDGE, 200, H);
    expect(x).toBe(100);
    expect(y).toBe(DIAL_EDGE);
  });

  it("leaves the centre alone when there is no viewport (SSR)", () => {
    expect(clampRingCenter(10, 10, MENU_EDGE, Infinity, Infinity)).toEqual({ x: 10, y: 10 });
  });
});
