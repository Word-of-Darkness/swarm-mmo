import { describe, it, expect } from "vitest";
import { captionAbove, clampCaptionLeft, CAPTION_LINE_H, CAPTION_MARGIN } from "./RadialCaption";

// A two-line caption, the size the attack dial's intergalactic warning uses.
const H = 2 * CAPTION_LINE_H + 8;
const RING = 108; // the dial's radius + 16
const VIEWPORT = 800;

describe("captionAbove", () => {
  it("keeps a below-preferring caption below when it fits", () => {
    expect(captionAbove(400, RING, H, "below", VIEWPORT)).toBe(false);
  });

  it("flips a below-preferring caption above near the bottom edge", () => {
    // 780 + 108 leaves nothing below, and 780 - 108 leaves plenty above.
    expect(captionAbove(780, RING, H, "below", VIEWPORT)).toBe(true);
  });

  it("keeps an above-preferring caption above when it fits", () => {
    expect(captionAbove(400, RING, H, "above", VIEWPORT)).toBe(true);
  });

  it("flips an above-preferring caption below near the top edge", () => {
    // The dial opened at y=120: only 12px above the ring, but room below.
    expect(captionAbove(120, RING, H, "above", VIEWPORT)).toBe(false);
  });

  it("stays on the preferred side when it fits on neither", () => {
    // A viewport shorter than ring + caption on both sides.
    const tiny = 2 * RING + 10;
    expect(captionAbove(tiny / 2, RING, H, "above", tiny)).toBe(true);
    expect(captionAbove(tiny / 2, RING, H, "below", tiny)).toBe(false);
  });

  it("takes the preferred side when there is no viewport (SSR)", () => {
    expect(captionAbove(400, RING, H, "above", Infinity)).toBe(true);
    expect(captionAbove(400, RING, H, "below", Infinity)).toBe(false);
  });
});

describe("clampCaptionLeft", () => {
  const PHONE = 390;
  // "INTERGALACTIC - 94% lost in transit" at 11px, roughly.
  const WIDE = 230;

  it("leaves a caption that already fits centred on the ring", () => {
    expect(clampCaptionLeft(195, WIDE, PHONE)).toBe(195);
  });

  it("pulls a caption in from either side", () => {
    expect(clampCaptionLeft(40, WIDE, PHONE)).toBe(CAPTION_MARGIN + WIDE / 2);
    expect(clampCaptionLeft(360, WIDE, PHONE)).toBe(PHONE - CAPTION_MARGIN - WIDE / 2);
  });

  it("centres a caption too wide to fit either way", () => {
    expect(clampCaptionLeft(40, 400, PHONE)).toBe(PHONE / 2);
  });

  it("does nothing before the width has been measured", () => {
    // First render, offsetWidth not read yet: the caption sits where the ring says and
    // the layout effect moves it before paint.
    expect(clampCaptionLeft(40, 0, PHONE)).toBe(40);
  });

  it("does nothing when there is no viewport (SSR)", () => {
    expect(clampCaptionLeft(40, WIDE, Infinity)).toBe(40);
  });
});
