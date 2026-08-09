import { describe, it, expect } from "vitest";
import type { DbConnection } from "./generated";
import { isMeteorite } from "./dbHelpers";

/**
 * The SDK's unique-index `find` returns the row or `null`. A stub that returns
 * `undefined` on a miss would hide the bug this test exists for, so it returns `null`,
 * exactly like `lib/indexes.d.ts` declares.
 */
function connWithMeteorites(planetIds: bigint[]): DbConnection {
  return {
    db: {
      meteorite: {
        planetId: {
          find: (id: bigint) =>
            planetIds.includes(id) ? { planetId: id } : null,
        },
      },
    },
  } as unknown as DbConnection;
}

describe("isMeteorite", () => {
  it("is false for a planet with no meteorite row", () => {
    expect(isMeteorite(connWithMeteorites([]), 7n)).toBe(false);
    expect(isMeteorite(connWithMeteorites([9n]), 7n)).toBe(false);
  });

  it("is true for a planet that has one", () => {
    expect(isMeteorite(connWithMeteorites([7n]), 7n)).toBe(true);
  });
});
