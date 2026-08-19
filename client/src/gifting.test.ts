import { describe, expect, it } from "vitest";

import { GIFT_KIND_BLACK_HOLE, GIFT_KIND_PLANET, GIFT_KIND_SUN } from "./balance.generated";
import { canGive, giftKind } from "./gifting";

describe("giftKind", () => {
  it("maps every body kind to its wire byte", () => {
    expect(giftKind("planet")).toBe(GIFT_KIND_PLANET);
    expect(giftKind("sun")).toBe(GIFT_KIND_SUN);
    expect(giftKind("blackhole")).toBe(GIFT_KIND_BLACK_HOLE);
  });

  it("gives each kind a distinct byte", () => {
    const bytes = new Set([giftKind("planet"), giftKind("sun"), giftKind("blackhole")]);
    expect(bytes.size).toBe(3);
  });
});

describe("canGive", () => {
  const ok = { isMine: true, meteorite: false, hasClanmates: true };

  it("allows an owned, non-meteorite body when the player has clanmates", () => {
    expect(canGive(ok)).toBe(true);
  });

  it("refuses a body the player does not own", () => {
    expect(canGive({ ...ok, isMine: false })).toBe(false);
  });

  it("refuses a meteorite", () => {
    // Same rule as Upgrade and Auto: it expires within the hour, and it pays credits to
    // whoever holds it then.
    expect(canGive({ ...ok, meteorite: true })).toBe(false);
  });

  it("refuses when there is nobody to give to", () => {
    // A clanless player, or the only member of their own clan.
    expect(canGive({ ...ok, hasClanmates: false })).toBe(false);
  });
});
