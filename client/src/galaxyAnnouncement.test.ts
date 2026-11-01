import { describe, it, expect } from "vitest";
import { announcesNewGalaxies, parseEmailRecipients } from "./galaxyAnnouncement";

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

describe("announcesNewGalaxies", () => {
  it("announces from the canonical site", () => {
    expect(announcesNewGalaxies("https://www.swarm-mmo.com")).toBe(true);
    expect(announcesNewGalaxies("https://swarm-mmo.com/")).toBe(true);
  });

  it("stays silent from staging, previews and local runs", () => {
    // Staging runs the same image with its own database and its own Resend key. Its
    // galaxies do not exist in the live game, and its unsubscribe links write to the
    // staging database, so a player who unsubscribed from the live game kept receiving them.
    expect(announcesNewGalaxies("https://swarm-mmo-staging.up.railway.app")).toBe(false);
    expect(announcesNewGalaxies("http://localhost:8080")).toBe(false);
    expect(announcesNewGalaxies(undefined)).toBe(false);
    expect(announcesNewGalaxies("not a url")).toBe(false);
  });
});
