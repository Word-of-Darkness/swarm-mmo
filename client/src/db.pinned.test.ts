import { describe, expect, it } from "vitest";
import { buildAllianceSunQuery, buildDialTargetQuery, buildOwnBodiesQueries } from "./db";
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
 * the same query text as one — which for these three builders is trivially true, since none of
 * them takes per-body data as an argument at all any more. What is worth pinning instead is the
 * three-way split itself: each builder's shape is a function of only the one thing that should
 * move it (identity, alliance membership, or dial target), so a change to something else can
 * never force it to re-subscribe.
 */

const ME = "aa".repeat(32);
const MATE = "bb".repeat(32);

describe("buildOwnBodiesQueries", () => {
  it("holds nothing for a client that has not resolved an identity yet", () => {
    expect(buildOwnBodiesQueries("")).toEqual({ signature: "", queries: [] });
  });

  it("scopes both queries to self alone", () => {
    const { queries } = buildOwnBodiesQueries(ME);
    expect(queries).toEqual([
      `SELECT * FROM planet WHERE owner_key = x'${ME}'`,
      `SELECT * FROM sun2 WHERE owner_key = x'${ME}'`,
    ]);
  });

  it("gives the same non-empty signature every time, for any identity", () => {
    // The whole point: this shape never changes once armed, so re-arming with the same
    // identity must never look like a change to `SubscriptionSlot`.
    const a = buildOwnBodiesQueries(ME);
    const b = buildOwnBodiesQueries(ME);
    expect(a).toEqual(b);
    expect(a.signature).not.toBe("");
  });
});

describe("buildAllianceSunQuery", () => {
  it("holds nothing for a clanless player (self is covered by buildOwnBodiesQueries)", () => {
    expect(buildAllianceSunQuery(ME, [ME])).toEqual({ signature: "", queries: [] });
    expect(buildAllianceSunQuery(ME, [])).toEqual({ signature: "", queries: [] });
  });

  it("excludes self even when the caller includes it", () => {
    const { queries } = buildAllianceSunQuery(ME, [ME, MATE]);
    expect(queries).toEqual([`SELECT * FROM sun2 WHERE owner_key = x'${MATE}'`]);
  });

  it("bounds the query by MAX_CLAN_MEMBERS-worth of OTHER owners", () => {
    // MAX_CLAN_MEMBERS is 10 including self, so at most 9 others.
    const mates = Array.from({ length: 9 }, (_, i) => String(i).repeat(64));
    const { queries } = buildAllianceSunQuery(ME, [ME, ...mates]);
    expect(queries[0].split(" OR ")).toHaveLength(9);
    expect(queries[0].length).toBeLessThan(1000);
  });

  it("de-duplicates and orders owners so one alliance is one shape", () => {
    // Membership arrives from a Set whose iteration order is insertion order, so two clients
    // in the same clan would otherwise build different signatures for the same subscription.
    const a = buildAllianceSunQuery(ME, [MATE, ME, MATE]);
    const b = buildAllianceSunQuery(ME, [ME, MATE]);
    expect(a).toEqual(b);
  });

  it("only changes shape when the (self-excluded) owner set changes", () => {
    const bare = buildAllianceSunQuery(ME, [ME, MATE]).signature;
    expect(buildAllianceSunQuery(ME, [MATE, ME]).signature).toBe(bare);
    const third = "cc".repeat(32);
    expect(buildAllianceSunQuery(ME, [ME, MATE, third]).signature).not.toBe(bare);
  });
});

describe("buildDialTargetQuery", () => {
  it("holds nothing when there is no target", () => {
    expect(buildDialTargetQuery(null)).toEqual({ signature: "", queries: [] });
  });

  it("builds one position box around the target", () => {
    const { queries } = buildDialTargetQuery({ x: 100, y: -40 });
    expect(queries).toHaveLength(1);
    expect(queries[0]).toBe(
      `SELECT * FROM sun2 WHERE position_x >= ${100 - SUN_RADIUS} AND position_x <= ${100 + SUN_RADIUS}`
      + ` AND position_y >= ${-40 - SUN_RADIUS} AND position_y <= ${-40 + SUN_RADIUS}`,
    );
  });

  it("gives a new signature per target position", () => {
    const a = buildDialTargetQuery({ x: 1, y: 2 }).signature;
    const b = buildDialTargetQuery({ x: 1, y: 3 }).signature;
    expect(a).not.toBe(b);
    expect(buildDialTargetQuery({ x: 1, y: 2 }).signature).toBe(a);
  });
});
