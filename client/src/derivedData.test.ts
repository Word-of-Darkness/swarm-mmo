import { describe, it, expect } from "vitest";
import { Identity } from "spacetimedb";
import type { DbConnection } from "./generated";
import { buildBodyData, buildPlayerData } from "./derivedData";

const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);

/** A connection whose only readable tables are the ones `buildBodyData` walks. Every other
 *  table iterates empty, matching a fresh `buildPlayerData` call for an unlisted identity. */
function connWithPlanets(planets: { planetId: bigint; positionX: number; positionY: number; level: number; galaxyId: bigint; ownerId: Identity | null }[]): DbConnection {
  return {
    db: {
      planet: { iter: () => planets },
      sun2: { iter: () => [] },
      meteorite2: { iter: () => [] },
      base: { iter: () => [] },
      black_hole: { iter: () => [] },
      player_tech: { iter: () => [] },
      clan_member2: { iter: () => [] },
    },
  } as unknown as DbConnection;
}

describe("buildBodyData: planetById", () => {
  it("carries the same owner hex as planetOwnerHexByPos, for the same planet", () => {
    const conn = connWithPlanets([
      { planetId: 1n, positionX: 10, positionY: 20, level: 3, galaxyId: 1n, ownerId: new Identity(HEX_A) },
    ]);
    const players = buildPlayerData(conn, "");
    const body = buildBodyData(conn, players);

    const byPos = body.planetOwnerHexByPos.get("10,20");
    const byId = body.planetById.get(1n);
    expect(byId).toBeDefined();
    expect(byId!.ownerHex).toBe(byPos);
    expect(byId!.ownerHex).toBe(new Identity(HEX_A).toHexString());
  });

  it("carries null for an unowned planet", () => {
    const conn = connWithPlanets([
      { planetId: 2n, positionX: 0, positionY: 0, level: 1, galaxyId: 1n, ownerId: null },
    ]);
    const body = buildBodyData(conn, buildPlayerData(conn, ""));
    expect(body.planetById.get(2n)?.ownerHex).toBeNull();
  });

  it("does not let two planets' owners collide", () => {
    // The regression a hoisting mistake in the build loop would cause: computing the
    // owner once outside the per-planet iteration, or reusing a shared variable, would
    // make every planet after the first read back the same owner.
    const conn = connWithPlanets([
      { planetId: 1n, positionX: 0, positionY: 0, level: 1, galaxyId: 1n, ownerId: new Identity(HEX_A) },
      { planetId: 2n, positionX: 5, positionY: 5, level: 1, galaxyId: 1n, ownerId: new Identity(HEX_B) },
      { planetId: 3n, positionX: 9, positionY: 9, level: 1, galaxyId: 1n, ownerId: null },
    ]);
    const body = buildBodyData(conn, buildPlayerData(conn, ""));

    expect(body.planetById.get(1n)?.ownerHex).toBe(new Identity(HEX_A).toHexString());
    expect(body.planetById.get(2n)?.ownerHex).toBe(new Identity(HEX_B).toHexString());
    expect(body.planetById.get(3n)?.ownerHex).toBeNull();
  });

  it("still carries position, level and galaxy, unchanged", () => {
    const conn = connWithPlanets([
      { planetId: 7n, positionX: 42, positionY: -3, level: 5, galaxyId: 9n, ownerId: null },
    ]);
    const body = buildBodyData(conn, buildPlayerData(conn, ""));
    expect(body.planetById.get(7n)).toEqual({
      x: 42, y: -3, level: 5, galaxyId: 9n, ownerHex: null,
    });
  });
});
