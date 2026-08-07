import { test, expect } from "./helpers/base-test";
import { enterGame, spawnMeteorite } from "./helpers/test-utils";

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

/** True when a nullable column came back as SQL NULL / SATS `None` (`[1, []]`). */
function isNone(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  return Array.isArray(v) && v[0] === 1;
}

/** The id of a galaxy that has finished generating, or "" while none has. */
async function readyGalaxyId(): Promise<string> {
  const rows = await querySql("SELECT galaxy_id, ready FROM galaxy");
  const ready = rows.find((r) => col(r, "ready", 1) === true);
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
// The payout itself needs a player to own a meteorite when its timer runs out, which
// means capturing a body that lands at a random point in a 256-radius disk — not
// reachable from a browser test. The credit grant is three lines around `update_private`
// and is verified by hand; the placement maths is covered by Rust unit tests
// (`disk_offset_from_rolls`, `core_proximity`).
//
// What IS reachable, and is asserted below: a spawned meteorite is a genuine neutral
// planet on an unoccupied cell, an expired one takes its planet with it, and a meteorite
// never inflates anyone's planet total.
test.describe("Meteorites", () => {
  test("a spawned meteorite is a real neutral planet on a free cell", async ({ page }) => {
    await enterGame(page);
    const galaxyId = await waitFor(readyGalaxyId, (id) => id !== "");
    expect(galaxyId, "no ready galaxy to spawn a meteorite into").not.toBe("");

    expect(await spawnMeteorite(galaxyId)).toBe(true);

    const meteorites = await querySql(
      `SELECT planet_id, galaxy_id, position_x, position_y FROM meteorite WHERE galaxy_id = ${galaxyId}`
    );
    expect(meteorites.length).toBeGreaterThanOrEqual(1);
    const m = meteorites[meteorites.length - 1];
    const planetId = String(col(m, "planet_id", 0));
    const mx = Number(col(m, "position_x", 2));
    const my = Number(col(m, "position_y", 3));

    // The body is an ordinary planet row: neutral, level 1, in the same galaxy, at the
    // meteorite's coordinates. Everything downstream — capture, production, rendering —
    // rides on that being true rather than on meteorite-specific code.
    const planets = await querySql(
      `SELECT owner_id, level, galaxy_id, position_x, position_y, probe_count FROM planet WHERE planet_id = ${planetId}`
    );
    expect(planets.length).toBe(1);
    expect(isNone(col(planets[0], "owner_id", 0))).toBe(true);
    expect(Number(col(planets[0], "level", 1))).toBe(1);
    expect(String(col(planets[0], "galaxy_id", 2))).toBe(String(galaxyId));
    expect(Number(col(planets[0], "position_x", 3))).toBe(mx);
    expect(Number(col(planets[0], "position_y", 4))).toBe(my);
    // Rim garrisons start at 1; a meteorite nobody has to fight for would be a bug.
    expect(Number(col(planets[0], "probe_count", 5))).toBeGreaterThanOrEqual(1);

    // Placement rejects occupied cells, so nothing else may stand here.
    const sameCell = await querySql(
      `SELECT planet_id FROM planet WHERE position_x = ${mx} AND position_y = ${my}`
    );
    expect(sameCell.length).toBe(1);
    const suns = await querySql(
      `SELECT sun_id FROM sun WHERE position_x = ${mx} AND position_y = ${my}`
    );
    expect(suns.length).toBe(0);

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("an unclaimed meteorite disappears with its planet when it expires", async ({ page }) => {
    await enterGame(page);
    const galaxyId = await waitFor(readyGalaxyId, (id) => id !== "");
    expect(galaxyId).not.toBe("");

    const idsInGalaxy = async () => {
      const rows = await querySql(`SELECT planet_id FROM meteorite WHERE galaxy_id = ${galaxyId}`);
      return rows.map((r) => String(col(r, "planet_id", 0)));
    };
    const before = new Set(await idsInGalaxy());

    // Two seconds instead of an hour. Nobody captures it, so the payout branch is
    // skipped and only the cleanup runs.
    expect(await spawnMeteorite(galaxyId, 2000)).toBe(true);

    const spawned = (await idsInGalaxy()).find((id) => !before.has(id));
    expect(spawned, "spawn_meteorite reported success but added no row").toBeTruthy();

    const remaining = await waitFor(
      () => querySql(`SELECT planet_id FROM meteorite WHERE planet_id = ${spawned}`),
      (rows) => rows.length === 0
    );
    expect(remaining.length).toBe(0);

    // The body goes with it — an expiry must never leave a stray planet behind.
    const orphan = await querySql(`SELECT planet_id FROM planet WHERE planet_id = ${spawned}`);
    expect(orphan.length).toBe(0);

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("meteorites do not count toward a player's planet total", async ({ page }) => {
    await enterGame(page);
    const galaxyId = await waitFor(readyGalaxyId, (id) => id !== "");
    expect(galaxyId).not.toBe("");

    // A meteorite spawns neutral, so what this pins is the denominator: adding one must
    // not move any player's credited planet count.
    const readCounts = async () => {
      const rows = await querySql("SELECT identity, planet_count FROM player WHERE eliminated = false");
      return rows.map((r) => `${col(r, "identity", 0)}:${col(r, "planet_count", 1)}`).sort().join(",");
    };
    const before = await readCounts();
    expect(before).not.toBe("");
    expect(await spawnMeteorite(galaxyId)).toBe(true);
    expect(await readCounts()).toBe(before);

    await expect(page.locator("canvas")).toBeVisible();
  });
});
