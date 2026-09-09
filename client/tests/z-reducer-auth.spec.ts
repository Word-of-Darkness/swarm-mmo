import { test, expect } from "./helpers/base-test";
import {
  enterGame,
  spawnMeteorite,
  callAsPlayer,
  getServiceToken,
  querySql,
  SPAWNABLE_GALAXY_SQL,
} from "./helpers/test-utils";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";

/**
 * `process_meteorite_expiry_v2` pays out METEORITE_REWARD_CREDITS and deletes the meteorite.
 * Nobody but the scheduler may set that off: the credits it mints are the ones Stripe sells,
 * which is why the reducer that creates meteorites is service-gated in the first place.
 *
 * The `_v2` name is load-bearing here. Comets moved to their own table and the expiry job's
 * key went from a planet id to the comet's own; the original name is still bound to a
 * do-nothing stub, so a test aimed at it would pass while guarding nothing at all.
 *
 * SpacetimeDB 2.2 already refuses an ordinary player before the module sees the call, so the
 * module-side `is_scheduler` guard is what stops the database owner, and what would stop a
 * client if a later host version stopped refusing them. Both are covered below.
 */
test.describe("Scheduled reducer authorization", () => {
  /**
   * The name on the wire, which is not the name in the Rust source. SpacetimeDB inserts an
   * underscore before a trailing digit when it mangles an identifier, so
   * `process_meteorite_expiry_v2` is reachable as `process_meteorite_expiry_v_2`. The
   * unmangled spelling comes back as "No such procedure", which this file would otherwise
   * report as a passing authorization guard. `process_sun_production_v2` and
   * `process_command_schedule_v2` are mangled the same way.
   */
  const EXPIRY_REDUCER = "process_meteorite_expiry_v_2";

  // `scheduled_at` is a ScheduleAt sum whose Time variant wraps a Timestamp, and the JSON
  // encoding wants that timestamp spelled out. Any other shape is rejected as a malformed
  // argument before the reducer runs, which would make the assertions below vacuous.
  function expirySchedule(meteoriteId: number) {
    const oneHourFromNow = (Date.now() + 60 * 60 * 1000) * 1000;
    return {
      scheduled_id: 0,
      scheduled_at: { Time: { __timestamp_micros_since_unix_epoch__: oneHourFromNow } },
      meteorite_id: meteoriteId,
    };
  }

  /** Call a reducer as the database owner, the identity the publish script deploys with. */
  async function callAsOwner(reducer: string, args: unknown[]): Promise<string> {
    const res = await fetch(
      `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/call/${reducer}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${getServiceToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      }
    );
    return res.ok ? "" : await res.text();
  }

  async function meteoriteIds(): Promise<number[]> {
    // Comets moved off the `meteorite` table (retired, permanently empty) onto their own
    // `meteorite2`, keyed by `meteorite_id` rather than a planet id.
    const rows = await querySql("SELECT meteorite_id FROM meteorite2");
    return rows.map((r) => Number(Array.isArray(r) ? r[0] : r.meteorite_id));
  }

  /** Force a meteorite into a ready galaxy and return its `meteorite_id`. */
  async function spawnAndFind(): Promise<number> {
    // The shielded one, so the meteorite lands in the galaxy the entered player is in
    // rather than in the open galaxy the world keeps as an attack target.
    const galaxies = await querySql(SPAWNABLE_GALAXY_SQL);
    expect(galaxies.length, "no ready galaxy to spawn into").toBeGreaterThan(0);
    const galaxyId = Number(Array.isArray(galaxies[0]) ? galaxies[0][0] : galaxies[0].galaxy_id);

    const before = await meteoriteIds();
    // Default lifetime (one hour), so the scheduler's own expiry cannot race the test.
    expect(await spawnMeteorite(galaxyId), "spawn_meteorite failed").toBeTruthy();

    const spawned = (await meteoriteIds()).find((id) => !before.includes(id));
    expect(spawned, "spawn_meteorite reported success but added no row").toBeDefined();
    return spawned!;
  }

  test("the owner cannot fire process_meteorite_expiry_v2 to cash in a meteorite early", async () => {
    const meteoriteId = await spawnAndFind();

    const err = await callAsOwner(EXPIRY_REDUCER, [expirySchedule(meteoriteId)]);
    // Empty means the module accepted the arguments and ran the reducer, which is the point:
    // a rejected payload would never reach the guard and the survival check below would pass
    // for the wrong reason.
    expect(err, "process_meteorite_expiry_v2 rejected the payload before reaching the guard").toBe("");

    // Expiry pays out and deletes. Refusing the caller leaves the meteorite alone.
    expect(await meteoriteIds()).toContain(meteoriteId);
  });

  test("an ordinary player cannot reach a scheduled reducer at all", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const meteoriteId = await spawnAndFind();

    // The host refuses the name before the module is consulted, so this is a 404 rather than
    // the empty body a reducer that actually ran returns.
    const err = await callAsPlayer(page, EXPIRY_REDUCER, [expirySchedule(meteoriteId)]);
    expect(err).toContain("No such procedure");

    expect(await meteoriteIds()).toContain(meteoriteId);
  });
});
