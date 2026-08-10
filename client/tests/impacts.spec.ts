import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, callAsPlayer, querySql } from "./helpers/test-utils";
import { col, identityOf, UNOWNED_KEY } from "./helpers/db";
import { IMPACT_MS } from "../src/impacts";

/**
 * Arrival shockwaves: the flash a swarm makes when it lands.
 *
 * The animation itself is a canvas draw, so what is asserted here is the thing that
 * decides whether it plays at all. A swarm landing is not an event the client receives;
 * it is the swarm row being deleted by the server tick that resolved the fight. The
 * same row is also deleted when the viewport subscription moves, so a naive
 * implementation flashes a landing on every planet you pan away from.
 *
 * `window.__impactCount` is a counter GameCanvas keeps for exactly this, in the style of
 * the `__test*` hooks in db.ts. The geometry, the cap and the arrival test itself are
 * unit-tested in src/impacts.test.ts.
 */

const impactCount = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __impactCount?: number }).__impactCount ?? 0);

/** The player's home planet, and the nearest neutral planet in the same galaxy. */
async function nearestNeutral(page: Page): Promise<{ home: number; target: number; probes: number }> {
  const id = await identityOf(page);
  const mine = await querySql(
    `SELECT planet_id, position_x, position_y, probe_count, galaxy_id FROM planet WHERE owner_key = x'${id}'`,
  );
  expect(mine.length, "the player owns no planet").toBeGreaterThan(0);
  const home = {
    id: Number(col(mine[0], "planet_id", 0)),
    x: Number(col(mine[0], "position_x", 1)),
    y: Number(col(mine[0], "position_y", 2)),
    probes: Number(col(mine[0], "probe_count", 3)),
    galaxy: Number(col(mine[0], "galaxy_id", 4)),
  };

  const free = await querySql(
    `SELECT planet_id, position_x, position_y FROM planet WHERE owner_key = x'${UNOWNED_KEY}' AND galaxy_id = ${home.galaxy} LIMIT 200`,
  );
  expect(free.length, "the home galaxy has no neutral planet").toBeGreaterThan(0);

  // Nearest, because swarm speed scales with distance and this test waits out the flight.
  let best = { id: 0, d: Infinity };
  for (const row of free) {
    const x = Number(col(row, "position_x", 1));
    const y = Number(col(row, "position_y", 2));
    const d = Math.hypot(x - home.x, y - home.y);
    if (d < best.d) best = { id: Number(col(row, "planet_id", 0)), d };
  }
  return { home: home.id, target: best.id, probes: home.probes };
}

/** When the in-flight swarm aimed at `target` is due, in epoch ms. */
async function arrivalOf(target: number): Promise<number> {
  const rows = await querySql(
    `SELECT arrival_time FROM swarm WHERE target_planet_id = ${target}`,
  );
  expect(rows.length, "the swarm is not in flight").toBeGreaterThan(0);
  // SpacetimeDB timestamps come back in microseconds.
  return Number(col(rows[0], "arrival_time", 0)) / 1000;
}

test.describe("Arrival shockwaves", () => {
  test("a landing plays one shockwave", async ({ page }) => {
    await enterGame(page);
    const { home, target, probes } = await nearestNeutral(page);

    const before = await impactCount(page);
    expect(await callAsPlayer(page, "launch_swarm", [home, target, Math.max(1, Math.floor(probes / 2))])).toBe("");

    const due = await arrivalOf(target);
    // Wait past the arrival, then give the client a moment to see the row go.
    await page.waitForTimeout(Math.max(0, due - Date.now()) + 1500);

    const after = await impactCount(page);
    expect(after, "the landing played no shockwave").toBeGreaterThan(before);
    // One swarm, one flash: a per-frame diff that re-fires would show up as many.
    expect(after - before).toBe(1);
  });

  test("panning the camera during a flight plays none", async ({ page }) => {
    await enterGame(page);
    const { home, target, probes } = await nearestNeutral(page);
    expect(await callAsPlayer(page, "launch_swarm", [home, target, Math.max(1, Math.floor(probes / 4))])).toBe("");

    const due = await arrivalOf(target);
    const before = await impactCount(page);

    // Pan far enough to re-subscribe, which deletes the in-flight swarm's row from the
    // client. Stop well before the arrival so nothing has actually landed yet.
    const canvas = page.locator("canvas").first();
    await canvas.click({ position: { x: 40, y: 40 } });
    for (let i = 0; i < 40 && Date.now() < due - 2500; i++) {
      await page.keyboard.press("d");
    }

    expect(Date.now(), "the swarm arrived before the pan finished").toBeLessThan(due - 1000);
    expect(await impactCount(page), "panning fabricated a landing").toBe(before);
  });

  test("the animation is short enough to be an effect, not a state", async () => {
    // A guard on the constant itself: a shockwave that outlasts a fast exchange would
    // leave the map permanently washed in rings.
    expect(IMPACT_MS).toBeLessThanOrEqual(1500);
  });
});
