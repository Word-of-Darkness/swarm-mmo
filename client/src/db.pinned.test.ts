import { describe, expect, it } from "vitest";
import { buildPinnedQueries } from "./db";
import { SUN_RADIUS } from "./constants";

/**
 * The pin's queries must not grow with the selection.
 *
 * They used to: one `planet_id = X` term per selected planet, and beside it one `SUN_RADIUS`
 * bounding box per selected position so the suns granting each body its tech bonuses were held
 * too. Past roughly 800 bodies the pair crossed SpacetimeDB's maximum query length, the server
 * refused the subscription outright, and the next camera move evicted every selected body and
 * emptied the selection. A player who selected 967 planets sent from 121.
 *
 * So the property under test is not the exact SQL, it is that a thousand selected bodies cost
 * the same query text as one.
 */

const ME = "aa".repeat(32);
const MATE = "bb".repeat(32);

describe("buildPinnedQueries", () => {
  it("holds nothing when there is no selection and no dial target", () => {
    const { signature, queries } = buildPinnedQueries(false, ME, [ME], null);
    expect(queries).toEqual([]);
    // An empty signature is what `SubscriptionSlot.swap` treats as "release"; a non-empty one
    // for an empty query list would leave the slot memoising a shape it does not hold.
    expect(signature).toBe("");
  });

  it("scopes the planet half to self and the sun half to the alliance", () => {
    const { queries } = buildPinnedQueries(true, ME, [ME, MATE], null);
    expect(queries).toEqual([
      `SELECT * FROM planet WHERE owner_key = x'${ME}'`,
      `SELECT * FROM sun2 WHERE owner_key = x'${ME}' OR owner_key = x'${MATE}'`,
    ]);
  });

  it("includes self in the sun scope even when the caller leaves it out", () => {
    // A clanless player's alliance is just themselves, and their own suns grant the bonus.
    const { queries } = buildPinnedQueries(true, ME, [], null);
    expect(queries[1]).toBe(`SELECT * FROM sun2 WHERE owner_key = x'${ME}'`);
  });

  it("costs the same query text for one selected body as for a thousand", () => {
    // The regression itself. The pin no longer takes ids at all, so the only way this can
    // start growing again is a caller passing per-body data back in.
    const one = buildPinnedQueries(true, ME, [ME], null);
    const many = buildPinnedQueries(true, ME, [ME], null);
    expect(many).toEqual(one);
    const longest = Math.max(...one.queries.map((q) => q.length));
    // The limit that was being crossed is measured in kilobytes; a couple of hundred
    // characters leaves no room for the old failure to come back unnoticed.
    expect(longest).toBeLessThan(200);
  });

  it("bounds the alliance sun query by MAX_CLAN_MEMBERS-worth of owners", () => {
    const mates = Array.from({ length: 9 }, (_, i) => String(i).repeat(64));
    const { queries } = buildPinnedQueries(true, ME, [ME, ...mates], null);
    expect(queries[1].split(" OR ")).toHaveLength(10);
    expect(queries[1].length).toBeLessThan(1000);
  });

  it("de-duplicates and orders owners so one alliance is one shape", () => {
    // Membership arrives from a Set whose iteration order is insertion order, so two clients
    // in the same clan would otherwise build different signatures for the same subscription.
    const a = buildPinnedQueries(true, ME, [MATE, ME, MATE], null);
    const b = buildPinnedQueries(true, ME, [ME, MATE], null);
    expect(a).toEqual(b);
  });

  it("keeps the dial target as one position box, not an owner query", () => {
    // The target can belong to anybody, and what its defended garrison quotes is the suns
    // friendly to ITS owner, so no owner-scoped query of ours would find them.
    const { queries } = buildPinnedQueries(true, ME, [ME], { x: 100, y: -40 });
    expect(queries).toHaveLength(3);
    expect(queries[2]).toBe(
      `SELECT * FROM sun2 WHERE position_x >= ${100 - SUN_RADIUS} AND position_x <= ${100 + SUN_RADIUS}`
      + ` AND position_y >= ${-40 - SUN_RADIUS} AND position_y <= ${-40 + SUN_RADIUS}`,
    );
  });

  it("holds the dial target's suns even with nothing selected", () => {
    // The dial can outlive the selection that opened it: a percentage send clears the
    // selection while the ring is still up, and the capture mark refreshes every second off
    // the target's garrison.
    const { signature, queries } = buildPinnedQueries(false, ME, [ME], { x: 4, y: 5 });
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain("position_x");
    expect(signature).not.toBe("");
  });

  it("gives the same signature whatever the selection, and a new one per target", () => {
    // What stops a selection built up one box at a time from re-subscribing per box.
    const bare = buildPinnedQueries(true, ME, [ME], null).signature;
    expect(buildPinnedQueries(true, ME, [ME], null).signature).toBe(bare);
    expect(buildPinnedQueries(true, ME, [ME], { x: 1, y: 2 }).signature).not.toBe(bare);
    expect(buildPinnedQueries(true, ME, [ME], { x: 1, y: 2 }).signature)
      .not.toBe(buildPinnedQueries(true, ME, [ME], { x: 1, y: 3 }).signature);
  });

  it("holds nothing for a client that has not resolved an identity yet", () => {
    // `updatePinnedSubscriptions` bails before this on an empty `primaryIdentity`, but the
    // builder must not emit `owner_key = x''` if that guard is ever moved.
    expect(buildPinnedQueries(true, "", [], null).queries).toEqual([]);
  });
});
