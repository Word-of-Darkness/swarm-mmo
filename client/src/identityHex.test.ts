import { describe, it, expect } from "vitest";
import { Identity } from "spacetimedb";
import { hexOf, hexOfOrNull, identityIs, hexKey } from "./identityHex";

const HEX_A = "a".repeat(64);
const HEX_B = "0123456789abcdef".repeat(4);

describe("hexOf", () => {
  it("matches the SDK's own toHexString", () => {
    for (const hex of [HEX_A, HEX_B]) {
      const id = new Identity(hex);
      expect(hexOf(id)).toBe(id.toHexString());
    }
  });

  it("returns the same value on repeat calls and across distinct instances", () => {
    const first = new Identity(HEX_B);
    const second = new Identity(HEX_B);
    expect(hexOf(first)).toBe(hexOf(first));
    // Different object, same underlying u256 — must resolve to the same string.
    expect(hexOf(second)).toBe(hexOf(first));
  });

  it("keeps distinct identities distinct", () => {
    expect(hexOf(new Identity(HEX_A))).not.toBe(hexOf(new Identity(HEX_B)));
  });
});

describe("hexOfOrNull", () => {
  it("passes through null and undefined", () => {
    expect(hexOfOrNull(null)).toBeNull();
    expect(hexOfOrNull(undefined)).toBeNull();
  });

  it("resolves a present identity", () => {
    const id = new Identity(HEX_A);
    expect(hexOfOrNull(id)).toBe(id.toHexString());
  });
});

describe("hexKey / identityIs", () => {
  it("round-trips a hex string through the u256 key", () => {
    const key = hexKey(HEX_B);
    expect(key).not.toBeNull();
    // The key must be the same u256 the SDK stores, so hexOf recovers the string.
    expect(hexOf(new Identity(HEX_B))).toBe(HEX_B);
    expect(new Identity(HEX_B).__identity__).toBe(key);
  });

  it("matches identityIs against the identity it was parsed from", () => {
    const key = hexKey(HEX_A);
    expect(identityIs(new Identity(HEX_A), key)).toBe(true);
    expect(identityIs(new Identity(HEX_B), key)).toBe(false);
  });

  it("treats a missing identity or key as no match", () => {
    expect(identityIs(null, hexKey(HEX_A))).toBe(false);
    expect(identityIs(undefined, hexKey(HEX_A))).toBe(false);
    expect(identityIs(new Identity(HEX_A), null)).toBe(false);
  });

  it("rejects strings that are not 64 hex characters", () => {
    expect(hexKey("")).toBeNull();
    expect(hexKey("abc")).toBeNull();
    expect(hexKey("z".repeat(64))).toBeNull();
    expect(hexKey(HEX_A + "0")).toBeNull();
  });
});
