import { describe, it, expect } from "vitest";
import { parseEmailRecipients } from "./galaxyAnnouncement";

/** One result set as the SpacetimeDB SQL endpoint returns it. */
function sqlResult(rows: unknown[]): unknown {
  return [{ schema: { elements: [] }, rows }];
}

describe("parseEmailRecipients", () => {
  it("reads a set locale from the Option sum encoding", () => {
    // The regression this exists for. `Some("de")` arrives as `[0, "de"]` (tag 0 is
    // `some`), captured from a local SpacetimeDB. Reading element 0 took the tag for the
    // value, so every player was mailed in English whatever they had picked.
    expect(parseEmailRecipients(sqlResult([["a@example.com", [0, "de"]]]))).toEqual([
      { email: "a@example.com", locale: "de" },
    ]);
  });

  it("falls back to English for an unset locale", () => {
    // `None` arrives as `[1, []]`.
    expect(parseEmailRecipients(sqlResult([["a@example.com", [1, []]]]))).toEqual([
      { email: "a@example.com", locale: "en" },
    ]);
  });

  it("falls back to English for a locale that is not published", () => {
    expect(parseEmailRecipients(sqlResult([["a@example.com", [0, "xx"]]]))).toEqual([
      { email: "a@example.com", locale: "en" },
    ]);
  });

  it("returns nothing for an empty or malformed result", () => {
    expect(parseEmailRecipients(sqlResult([]))).toEqual([]);
    expect(parseEmailRecipients([])).toEqual([]);
    expect(parseEmailRecipients(null)).toEqual([]);
  });
});
