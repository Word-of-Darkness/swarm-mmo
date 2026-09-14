import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, resetModuleState, querySql } from "./helpers/test-utils";
import { GALAXY_RADIUS, GALAXY_SPAWN_MIN_RADIUS_FRAC } from "../src/constants";

/**
 * Guards on the two world invariants the server-load work is about to lean on:
 *
 *  - `planet.owner_key` / `sun.owner_key` faithfully mirror `owner_id`, because the
 *    recounts are moving from a full-table scan of `owner_id` onto the `owner_key`
 *    index. A stale mirror would silently persist wrong `planet_count` / `sun_count`.
 *  - spawns are drawn from the WHOLE set of clear ring planets, not the first one, and
 *    stay spaced apart.
 *
 * The assertions are written so they never depend on how the SQL endpoint encodes an
 * `Option<Identity>` — SpacetimeDB cannot filter on that column at all, which is the
 * reason the mirror exists. Everything here goes through `owner_key` (a plain `Identity`,
 * so it is filterable) and cross-checks it against a count the server derived from
 * `owner_id`.
 */

// Mirror of the server's PLAYER_SPAWN_SPACING; not exported to the client, so it is
// restated here. If the server constant moves, this test starts failing rather than
// quietly passing against the wrong spacing.
const PLAYER_SPAWN_SPACING = 24;
// `Identity::ZERO`, the stand-in for "no owner" in the mirror columns (`unowned_key`).
const UNOWNED_KEY = "0".repeat(64);

test.beforeAll(async () => { await resetModuleState(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function idSet(rows: any[], name: string): Set<string> {
  return new Set(rows.map((r) => String(col(r, name, 0))));
}

async function identityOf(page: Page): Promise<string> {
  const hex = await page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity || ""
  );
  expect(hex, "page never resolved an identity").toBeTruthy();
  return hex;
}

/** Planet ids the mirror index attributes to `hex`. */
async function ownedPlanetIds(hex: string): Promise<Set<string>> {
  return idSet(await querySql(`SELECT planet_id FROM planet WHERE owner_key = x'${hex}'`), "planet_id");
}

/**
 * The server's own count, computed from `owner_id` — the ground truth to compare against.
 * Lives on `player_score`, not `player` (see `write_planet_count` in lib.rs); a spawned
 * player always has a row there already, because `recount_planets` runs on spawn.
 */
async function reportedPlanetCount(hex: string): Promise<number> {
  const rows = await querySql(`SELECT planet_count FROM player_score WHERE identity = x'${hex}'`);
  expect(rows.length, "no player_score row for the connected identity").toBe(1);
  return Number(col(rows[0], "planet_count", 0));
}

/** Meteorites are excluded from `planet_count`: they expire, so they are not holdings. */
async function meteoriteIds(): Promise<Set<string>> {
  return idSet(await querySql("SELECT planet_id FROM meteorite"), "planet_id");
}

/** Voluntarily eliminate the player, releasing every holding. */
async function restart(page: Page): Promise<void> {
  await page.evaluate(() => {
    const conn = (window as unknown as { __spacetimeDbConn?: { reducers: { restartPlayer: (a: object) => void } } })
      .__spacetimeDbConn;
    conn?.reducers.restartPlayer({});
  });
  await page.waitForTimeout(3000);
}

/** What `planet_count` should equal: owned per the mirror, minus anything temporary. */
async function keepablePlanetIds(hex: string): Promise<string[]> {
  const owned = await ownedPlanetIds(hex);
  const meteorites = await meteoriteIds();
  return [...owned].filter((id) => !meteorites.has(id));
}

test.describe("Ownership integrity", () => {
  test("planet_count matches the planets the owner_key index attributes to the player", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(3000);
    const hex = await identityOf(page);

    const keepable = await keepablePlanetIds(hex);

    // Non-vacuous: a freshly spawned player holds their home planet, so a mirror that
    // never got written (every row still reading as unowned) fails here rather than
    // passing on an empty set.
    expect(keepable.length, "a spawned player should hold at least their home planet").toBeGreaterThan(0);
    expect(await reportedPlanetCount(hex)).toBe(keepable.length);
  });

  test("sun_count matches the suns the owner_key index attributes to the player", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(3000);
    const hex = await identityOf(page);

    const owned = idSet(await querySql(`SELECT sun_id FROM sun2 WHERE owner_key = x'${hex}'`), "sun_id");
    // sun_count lives on player_score now, not player — see reportedPlanetCount above.
    const rows = await querySql(`SELECT sun_count FROM player_score WHERE identity = x'${hex}'`);
    expect(rows.length).toBe(1);
    expect(Number(col(rows[0], "sun_count", 0))).toBe(owned.size);
  });

  test("every planet is attributed to exactly one owner_key bucket", async ({ page }) => {
    // Structural check on the mirror that needs no knowledge of the `Option<Identity>`
    // encoding: the unowned bucket plus one bucket per player must partition the table.
    // A mirror left at its `Identity::ZERO` default would put every planet in the unowned
    // bucket while `planet_count` still reports holdings — caught by the test above — and
    // a mirror pointing at the wrong identity is caught by the disjointness assertion.
    await enterGame(page);
    await page.waitForTimeout(3000);

    const all = idSet(await querySql("SELECT planet_id FROM planet"), "planet_id");
    expect(all.size, "world has no planets").toBeGreaterThan(0);

    const unowned = await ownedPlanetIds(UNOWNED_KEY);
    const players = await querySql("SELECT identity FROM player");
    expect(players.length).toBeGreaterThan(0);

    const seen = new Set<string>(unowned);
    let bucketed = unowned.size;
    for (const row of players) {
      const hex = String(col(row, "identity", 0)).replace(/^0x/, "");
      const owned = await ownedPlanetIds(hex);
      for (const id of owned) {
        expect(seen.has(id), `planet ${id} appears in two owner_key buckets`).toBe(false);
        seen.add(id);
      }
      bucketed += owned.size;
    }

    expect(bucketed, "buckets overlap").toBe(seen.size);
    expect(seen.size, "some planets are in no owner_key bucket at all").toBe(all.size);
  });

  test("restarting clears the mirror of every old holding", async ({ page }) => {
    // `restart_player` releases every planet through release_player_assets -> put_planet
    // and then respawns the player on a fresh home. The mirror must follow ownership down
    // to that one planet, or an index-based recount would keep attributing planets to a
    // player who no longer holds them.
    await enterGame(page);
    await page.waitForTimeout(3000);
    const hex = await identityOf(page);

    const before = await keepablePlanetIds(hex);
    expect(before.length, "nothing to release").toBeGreaterThan(0);
    expect(await reportedPlanetCount(hex)).toBe(before.length);

    await restart(page);

    const after = await ownedPlanetIds(hex);
    expect(after.size, "the mirror holds more than the new home").toBe(1);
    for (const id of before) {
      expect(after.has(id), `planet ${id} still attributed after release`).toBe(false);
    }
  });

  test("restarting also recounts planet_count", async ({ page }) => {
    // `release_player_assets` recounts planets as well as suns, so the cached count and the
    // ownership tables agree after the respawn. Before that, a voluntary restart left
    // `planet_count` frozen at its pre-restart value.
    await enterGame(page);
    await page.waitForTimeout(3000);
    const hex = await identityOf(page);
    expect((await keepablePlanetIds(hex)).length).toBeGreaterThan(0);

    await restart(page);

    expect(await reportedPlanetCount(hex)).toBe(1);
  });
});

test.describe("Spawn placement", () => {
  test("players land on distinct, spaced-out planets inside the spawn ring", async ({ browser }) => {
    // The spawn search collects every clear ring planet and draws uniformly. An
    // implementation that returned the first match instead would pin all three of these
    // players onto the same planet.
    const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
    const pages: Page[] = [];
    for (const ctx of contexts) {
      const p = await ctx.newPage();
      await enterGame(p);
      pages.push(p);
    }
    await pages[pages.length - 1].waitForTimeout(3000);

    const homes = await querySql("SELECT home_x, home_y FROM player WHERE eliminated = false");
    expect(homes.length).toBeGreaterThanOrEqual(3);

    const points = homes.map((r) => ({
      x: Number(col(r, "home_x", 0)),
      y: Number(col(r, "home_y", 1)),
    }));

    // Distinct: no two players share a home tile.
    const keys = new Set(points.map((p) => `${p.x},${p.y}`));
    expect(keys.size, "two players were placed on the same planet").toBe(points.length);

    // Spaced: the server rejects any candidate closer than PLAYER_SPAWN_SPACING to an
    // existing home.
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[i].x - points[j].x;
        const dy = points[i].y - points[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        expect(dist, `homes ${i} and ${j} are ${dist.toFixed(1)} GU apart`).toBeGreaterThanOrEqual(
          PLAYER_SPAWN_SPACING
        );
      }
    }

    // In the ring: never deeper than GALAXY_SPAWN_MIN_RADIUS_FRAC of the radius, measured
    // against the nearest galaxy centre. One grid unit of slack absorbs the integer
    // truncation the server does on the squared radius.
    const galaxies = (await querySql("SELECT center_x, center_y FROM galaxy")).map((r) => ({
      x: Number(col(r, "center_x", 0)),
      y: Number(col(r, "center_y", 1)),
    }));
    expect(galaxies.length).toBeGreaterThan(0);

    const ringMin = GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS - 1;
    for (const p of points) {
      const nearest = Math.min(
        ...galaxies.map((g) => Math.sqrt((p.x - g.x) ** 2 + (p.y - g.y) ** 2))
      );
      expect(nearest, `home (${p.x}, ${p.y}) sits inside the ring`).toBeGreaterThanOrEqual(ringMin);
      expect(nearest, `home (${p.x}, ${p.y}) sits outside the galaxy`).toBeLessThanOrEqual(GALAXY_RADIUS);
    }

    for (const ctx of contexts) await ctx.close();
  });
});
