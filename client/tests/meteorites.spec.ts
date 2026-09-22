import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, spawnMeteorite, getServiceToken, callAsPlayer } from "./helpers/test-utils";
import { querySqlAsOwner } from "./helpers/db";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
async function querySql(sql: string): Promise<any[]> {
  const url = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: sql,
  });
  if (!res.ok) return [];
  const data = await res.json();
  if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0].rows)) {
    return data[0].rows;
  }
  return [];
}

// The SQL endpoint returns rows as positional arrays, so every read goes through the
// column index of the SELECT that produced it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

/**
 * Milliseconds since the epoch for a SATS `Timestamp` column, which the SQL endpoint
 * returns as a one-element array holding the micros (`[1786119270965665]`).
 */
function timestampMs(v: unknown): number {
  const micros = Array.isArray(v) ? v[0] : v;
  return Number(micros) / 1000;
}

/** `owner_key` on an unowned meteorite: 32 zero bytes, the stand-in for `None`. */
const ZERO_IDENTITY = "0".repeat(64);

/** A write through the same endpoint; the owner token is what authorizes it. */
async function execSql(sql: string): Promise<boolean> {
  const url = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
    body: sql,
  });
  return res.ok;
}

async function identityOf(page: Page): Promise<string> {
  const hex = await page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity || ""
  );
  expect(hex, "page never resolved an identity").toBeTruthy();
  return hex;
}

/**
 * The player's home planet and the galaxy it sits in. SpacetimeDB cannot filter on
 * `Option<Identity>`, so ownership is read through the `owner_key` mirror (see
 * z-ownership-integrity.spec.ts).
 */
async function homePlanet(page: Page): Promise<{ planetId: string; galaxyId: string }> {
  const hex = await identityOf(page);
  const rows = await waitFor(
    () => querySql(`SELECT planet_id, galaxy_id FROM planet WHERE owner_key = x'${hex}'`),
    (r) => r.length > 0
  );
  expect(rows.length, "a spawned player should hold their home planet").toBeGreaterThan(0);
  return {
    planetId: String(col(rows[0], "planet_id", 0)),
    galaxyId: String(col(rows[0], "galaxy_id", 1)),
  };
}

/**
 * Every comet this spec put on the map, so `afterEach` can take it back off again.
 *
 * A galaxy holds at most METEORITE_MAX_PER_GALAXY (6) comets and the default lifetime is an
 * hour, so a spec that spawns one per test and walks away pins the cap for the rest of the
 * run: every later `spawn_meteorite` into that galaxy fails with "could not place", in a
 * spec that never mentions comets. The suite shares one database, so cleaning up is this
 * spec's job rather than the next one's problem.
 */
const spawnedHere = new Set<string>();

test.afterEach(async () => {
  for (const id of spawnedHere) {
    await execSql(`DELETE FROM meteorite_expiry_schedule2 WHERE meteorite_id = ${id}`);
    await execSql(`DELETE FROM meteorite2 WHERE meteorite_id = ${id}`);
  }
  spawnedHere.clear();
});

/** Drop a meteorite into `galaxyId` and return the `meteorite_id` of the one that appeared. */
async function spawnMeteoriteIn(galaxyId: string, lifetimeMs = 0): Promise<string> {
  const ids = async () => {
    const rows = await querySql(`SELECT meteorite_id FROM meteorite2 WHERE galaxy_id = ${galaxyId}`);
    return rows.map((r) => String(col(r, "meteorite_id", 0)));
  };
  const before = new Set(await ids());
  expect(await spawnMeteorite(galaxyId, lifetimeMs)).toBe(true);
  const spawned = (await ids()).find((id) => !before.has(id));
  expect(spawned, "spawn_meteorite reported success but added no row").toBeTruthy();
  spawnedHere.add(spawned!);
  return spawned!;
}

/**
 * A pair of adjacent empty cells to park two bodies on, one swarm-hop apart. Far outside
 * any galaxy disk, and positive: the SQL endpoint rejects a negative literal in a SET, so
 * a cell next to a home planet that happens to sit at negative coordinates is unwritable.
 * The distance from the galaxy center only feeds swarm speed, and out here that is the
 * rim rate, one tile per 15 s.
 */
const PARK_X = 1_000_000;
const PARK_Y = 1_000_000;

/**
 * Spawn a meteorite in `galaxyId` and take it with a swarm from `homeId`, returning its
 * `meteorite_id` and the garrison the capture left on it.
 *
 * Ownership cannot be faked: SQL cannot write an `Option<Identity>`, so the body is won in
 * combat, through `launch_swarm_at_meteorite` rather than an SQL UPDATE. Both bodies are
 * parked one tile apart first (see PARK_X) so the swarm arrives in seconds instead of
 * crossing the disk the meteorite landed in, and the garrison is dropped to 1 for the same
 * reason: a meteorite that lands near a core holds up to 1,000 probes. Ten probes are
 * sent, few enough that the capture leaves less than the 100 an upgrade would cost.
 */
async function captureMeteorite(
  page: Page,
  homeId: string,
  galaxyId: string,
  hex: string
): Promise<{ meteoriteId: string; probes: number }> {
  const meteoriteId = await spawnMeteoriteIn(galaxyId);
  expect(await execSql(
    `UPDATE planet SET position_x = ${PARK_X}, position_y = ${PARK_Y}, probe_count = 500 ` +
    `WHERE planet_id = ${homeId}`
  )).toBe(true);
  expect(await execSql(
    `UPDATE meteorite2 SET position_x = ${PARK_X + 1}, position_y = ${PARK_Y}, probe_count = 1 ` +
    `WHERE meteorite_id = ${meteoriteId}`
  )).toBe(true);

  expect(await callAsPlayer(page, "launch_swarm_at_meteorite", [Number(homeId), Number(meteoriteId), 10])).toBe("");

  const captured = await waitFor(
    () => querySql(
      `SELECT probe_count FROM meteorite2 WHERE meteorite_id = ${meteoriteId} AND owner_key = x'${hex}'`
    ),
    (rows) => rows.length > 0,
    60000
  );
  expect(captured.length, "the swarm never took the meteorite").toBe(1);
  const probes = Number(col(captured[0], "probe_count", 0));
  expect(probes).toBeGreaterThan(0);
  return { meteoriteId, probes };
}

/**
 * The id of a shielded galaxy that has finished generating, or "" while none has. Shielded
 * so the meteorite lands in the galaxy the player is in, not in the open galaxy the world
 * keeps as an attack target.
 */
async function readyGalaxyId(): Promise<string> {
  const rows = await querySql("SELECT galaxy_id, ready, cross_loss_pct FROM galaxy");
  const ready = rows.find(
    (r) => col(r, "ready", 1) === true && Number(col(r, "cross_loss_pct", 2)) === 100,
  );
  return ready ? String(col(ready, "galaxy_id", 0)) : "";
}

/**
 * Poll until `check` passes or the budget runs out. Both galaxy generation and meteorite
 * expiry are driven by scheduled reducers, so neither lands at an exact moment.
 */
async function waitFor<T>(fn: () => Promise<T>, check: (v: T) => boolean, timeoutMs = 20000): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!check(last) && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 400));
    last = await fn();
  }
  return last;
}

// What this file can and cannot reach.
//
// The payout itself needs a player to own a meteorite when its timer runs out, and an
// hour is not a test. The credit grant is three lines around `update_private` and is
// verified by hand; the placement maths is covered by Rust unit tests
// (`disk_offset_from_rolls`, `core_proximity`).
//
// A meteorite (comet, on screen) is its own table now, `meteorite2`, not a `planet` row
// plus a marker: it has no `level` and no `last_update_tick`, because it cannot be
// upgraded and produces nothing. What IS reachable, and is asserted below: a spawned
// meteorite is neutral with a garrison on a cell nothing else occupies, an expired one is
// removed, a meteorite never inflates anyone's planet total, and one that is captured
// produces nothing and cannot be upgraded, by hand or by automation, because neither
// reducer resolves a comet id as a planet id at all any more. Capture means fighting for a
// body that landed at a random point in a 256-radius disk, so those last two tests move it
// next to the attacker first (`captureMeteorite`, PARK_X).
test.describe("Meteorites", () => {
  test("a spawned meteorite is neutral with a garrison, on a cell nothing else occupies", async ({ page }) => {
    await enterGame(page);
    const galaxyId = await waitFor(readyGalaxyId, (id) => id !== "");
    expect(galaxyId, "no ready galaxy to spawn a meteorite into").not.toBe("");

    const meteoriteId = await spawnMeteoriteIn(galaxyId);

    const meteorites = await querySql(
      `SELECT owner_key, probe_count, position_x, position_y FROM meteorite2 WHERE meteorite_id = ${meteoriteId}`
    );
    expect(meteorites.length).toBe(1);
    const ownerKey = String(col(meteorites[0], "owner_key", 0)).replace(/^0x/i, "").toLowerCase().padStart(64, "0");
    expect(ownerKey).toBe(ZERO_IDENTITY);
    // Rim garrisons start at 1; a meteorite nobody has to fight for would be a bug.
    expect(Number(col(meteorites[0], "probe_count", 1))).toBeGreaterThanOrEqual(1);
    const mx = Number(col(meteorites[0], "position_x", 2));
    const my = Number(col(meteorites[0], "position_y", 3));

    // Placement rejects an occupied cell, so nothing else may stand here: no planet, no
    // sun, no base.
    const planets = await querySql(
      `SELECT planet_id FROM planet WHERE position_x = ${mx} AND position_y = ${my}`
    );
    expect(planets.length).toBe(0);
    const suns = await querySql(
      `SELECT sun_id FROM sun2 WHERE position_x = ${mx} AND position_y = ${my}`
    );
    expect(suns.length).toBe(0);
    const bases = await querySql(
      `SELECT base_id FROM base WHERE position_x = ${mx} AND position_y = ${my}`
    );
    expect(bases.length).toBe(0);

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("an unclaimed meteorite disappears when it expires", async ({ page }) => {
    await enterGame(page);
    const galaxyId = await waitFor(readyGalaxyId, (id) => id !== "");
    expect(galaxyId).not.toBe("");

    // Two seconds instead of an hour. Nobody captures it, so the payout branch is
    // skipped and only the cleanup runs.
    const meteoriteId = await spawnMeteoriteIn(galaxyId, 2000);

    const remaining = await waitFor(
      () => querySql(`SELECT meteorite_id FROM meteorite2 WHERE meteorite_id = ${meteoriteId}`),
      (rows) => rows.length === 0
    );
    expect(remaining.length).toBe(0);

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("a comet id is not a planet id, so only the comet reducer reaches one", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const { planetId: sourceId, galaxyId } = await homePlanet(page);
    const meteoriteId = await spawnMeteoriteIn(galaxyId);

    // Comets have their own id sequence now, so the same small number names a comet and,
    // usually, an unrelated planet. That is what replaced the old "a meteorite cannot be
    // automated / upgraded" checks: those reducers resolve their target through the
    // `planet` table, which no comet is in, so no number a caller can pass reaches one.
    // The hazard the check used to cover is gone; the hazard this test covers is the new
    // one, that a planet-target reducer might still land on a comet by number.
    expect(await execSql(`UPDATE planet SET probe_count = 100 WHERE planet_id = ${sourceId}`)).toBe(true);

    // Whether this found an unrelated planet holding the same number or nothing at all,
    // what must not happen is a swarm bound for the comet.
    await callAsPlayer(page, "launch_swarm", [Number(sourceId), Number(meteoriteId), 10]);
    expect(
      await querySql(`SELECT swarm_id FROM swarm WHERE target_meteorite_id = ${meteoriteId}`)
    ).toHaveLength(0);
    // Same number, same source, through the automation setter: it too resolves a planet.
    await callAsPlayer(page, "set_attack_automation", [Number(sourceId), Number(meteoriteId), 1000]);
    const autos = await querySqlAsOwner(
      `SELECT target_planet_id FROM attack_automation WHERE source_planet_id = ${sourceId}`
    );
    for (const row of autos) {
      // Whatever it resolved to is a planet row or the automation would not exist. Pinning
      // that is the point: the target column names the `planet` table and nothing else.
      const target = String(col(row, "target_planet_id", 0));
      const asPlanet = await querySql(`SELECT planet_id FROM planet WHERE planet_id = ${target}`);
      expect(asPlanet.length, "an attack automation resolved to something that is not a planet").toBe(1);
    }
    await callAsPlayer(page, "clear_attack_automation", [Number(sourceId)]);

    // The comet's own reducer is the only way in, and it is a manual send by design: a
    // comet is gone within the hour, so there is no relay that could usefully point at one.
    expect(
      await callAsPlayer(page, "launch_swarm_at_meteorite", [Number(sourceId), Number(meteoriteId), 10])
    ).toBe("");
    expect(
      await querySql(`SELECT swarm_id FROM swarm WHERE target_meteorite_id = ${meteoriteId}`)
    ).toHaveLength(1);
  });

  test("a swarm still in flight disappears when its meteorite expires", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const { planetId: sourceId, galaxyId } = await homePlanet(page);

    // Six seconds to live. A swarm covers at most one tile per 15 s (60 s per tile at
    // the 4x rim speed), and no two bodies share a tile, so whatever is launched here
    // is guaranteed to still be in flight when the timer runs out.
    const meteoriteId = await spawnMeteoriteIn(galaxyId, 6000);
    await execSql(`UPDATE planet SET probe_count = 100 WHERE planet_id = ${sourceId}`);
    expect(await callAsPlayer(page, "launch_swarm_at_meteorite", [Number(sourceId), Number(meteoriteId), 10])).toBe("");

    const inbound = async () =>
      querySql(`SELECT swarm_id, arrival_time FROM swarm WHERE target_meteorite_id = ${meteoriteId}`);
    const launched = await inbound();
    expect(launched.length, "the launch did not produce a swarm").toBe(1);
    // Non-vacuous: the swarm must outlive the meteorite, or its disappearance below
    // would just be an ordinary arrival.
    const arrivalMs = timestampMs(col(launched[0], "arrival_time", 1));
    expect(arrivalMs - Date.now()).toBeGreaterThan(6000);

    const remaining = await waitFor(
      () => querySql(`SELECT meteorite_id FROM meteorite2 WHERE meteorite_id = ${meteoriteId}`),
      (rows) => rows.length === 0
    );
    expect(remaining.length).toBe(0);

    // The swarm goes with the body, rather than flying on toward a body that is no
    // longer on the map until its arrival time comes round.
    expect((await inbound()).length).toBe(0);
  });

  test("an owned meteorite produces no probes", async ({ page }) => {
    // Ownership cannot be faked: SQL cannot write an `Option<Identity>`, so the body is
    // won in combat.
    test.setTimeout(90000);
    await enterGame(page, { freshIdentity: true });
    const hex = await identityOf(page);
    const { planetId: homeId, galaxyId } = await homePlanet(page);
    const { meteoriteId, probes: captureCount } = await captureMeteorite(page, homeId, galaxyId, hex);

    // A comet carries no `last_update_tick`: there is no production tick to materialize,
    // so unlike a planet its garrison is static from the instant combat sets it rather
    // than lazily. Waiting here only rules out some other process quietly touching the
    // row; there is no interval to let elapse first.
    await new Promise((r) => setTimeout(r, 3000));
    const after = await querySql(
      `SELECT probe_count FROM meteorite2 WHERE meteorite_id = ${meteoriteId} AND owner_key = x'${hex}'`
    );
    expect(after.length).toBe(1);
    expect(Number(col(after[0], "probe_count", 0))).toBe(captureCount);
  });

  test("an owned meteorite cannot be upgraded, by hand or by automation", async ({ page }) => {
    test.setTimeout(120000);
    await enterGame(page, { freshIdentity: true });
    const hex = await identityOf(page);
    const { planetId: homeId, galaxyId } = await homePlanet(page);
    const { meteoriteId } = await captureMeteorite(page, homeId, galaxyId, hex);

    // Enough probes on hand to pay for level 2, so what is being refused is the meteorite
    // rule and not the cost. The upgrade path is the only reason to write this count.
    expect(await execSql(
      `UPDATE meteorite2 SET probe_count = 1000 WHERE meteorite_id = ${meteoriteId}`
    )).toBe(true);

    // Both reducers resolve their id through the `planet` table only, so what refuses a
    // comet id here is the same lookup miss a bogus planet id would hit, not a
    // meteorite-specific check any more. The message is whatever that lookup returns
    // ("Planet not found", or "You don't own this planet" if the id happens to also name
    // someone else's planet), so only the refusal itself is asserted.
    const upgradeErr = await callAsPlayer(page, "upgrade_planet", [Number(meteoriteId)]);
    expect(upgradeErr).not.toBe("");
    const automationErr = await callAsPlayer(page, "set_upgrade_automation", [Number(meteoriteId)]);
    expect(automationErr).not.toBe("");

    const autos = await querySqlAsOwner(
      `SELECT planet_id FROM upgrade_automation WHERE planet_id = ${meteoriteId}`
    );
    expect(autos.length).toBe(0);
    const after = await querySql(
      `SELECT probe_count FROM meteorite2 WHERE meteorite_id = ${meteoriteId} AND owner_key = x'${hex}'`
    );
    expect(after.length).toBe(1);
    // The refusal must cost nothing either: a failed reducer is a rolled-back transaction.
    expect(Number(col(after[0], "probe_count", 0))).toBe(1000);

    // The home planet is an ordinary planet with the same probes on it, so the same two
    // calls succeed there. Without this the assertions above would also pass if upgrading
    // were broken outright.
    expect(await execSql(`UPDATE planet SET probe_count = 1000 WHERE planet_id = ${homeId}`)).toBe(true);
    expect(await callAsPlayer(page, "upgrade_planet", [Number(homeId)])).toBe("");
    expect(await callAsPlayer(page, "set_upgrade_automation", [Number(homeId)])).toBe("");
  });

  test("meteorites do not count toward a player's planet total", async ({ page }) => {
    await enterGame(page);
    const galaxyId = await waitFor(readyGalaxyId, (id) => id !== "");
    expect(galaxyId).not.toBe("");

    // A meteorite spawns neutral, so what this pins is the denominator: adding one must
    // not move any player's credited planet count. planet_count lives on player_score now,
    // not player (see write_planet_count in lib.rs), joined back to player for the
    // eliminated filter.
    const readCounts = async () => {
      const rows = await querySql(
        "SELECT player.identity, player_score.planet_count FROM player " +
          "JOIN player_score ON player.identity = player_score.identity " +
          "WHERE player.eliminated = false",
      );
      return rows.map((r) => `${col(r, "identity", 0)}:${col(r, "planet_count", 1)}`).sort().join(",");
    };
    const before = await readCounts();
    expect(before).not.toBe("");
    expect(await spawnMeteorite(galaxyId)).toBe(true);
    expect(await readCounts()).toBe(before);

    await expect(page.locator("canvas")).toBeVisible();
  });
});
