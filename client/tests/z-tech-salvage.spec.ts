/**
 * Salvage: Toughness on the attacking side.
 *
 * The arithmetic is pinned by `planet_combat_salvage_*` in server/spacetimedb/src/tests.rs,
 * including the property that matters most — it never changes who wins. What only shows up
 * end to end is that a real capture, through the friendly-sun gate, leaves the attacker
 * holding more than the plain subtraction would.
 *
 * `z-` prefixed and resetting: it grants suns and moves bodies.
 */
import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";
import { execSql, hex, identityOf } from "./helpers/db";
import {
  TECH,
  grantSunIn,
  launchAndRead,
  moveSunTo,
  parkPlanetAtSun,
  planetState,
  planetsOf,
  setTechLevel,
  waitForArrival,
  type ParkedSun,
} from "./helpers/tech";
import { MAX_UPGRADE_LEVEL, TECH_SALVAGE_PER_LEVEL } from "../src/constants";

interface Seat {
  page: import("@playwright/test").Page;
  id: string;
  planetId: number;
  galaxyId: number;
  sun: ParkedSun;
}

async function seat(browser: import("@playwright/test").Browser): Promise<Seat> {
  const page = await (await browser.newContext()).newPage();
  await enterGame(page, { freshIdentity: true });
  const id = await identityOf(page);
  const owned = await planetsOf(id);
  expect(owned.length, "a new player starts with a home planet").toBeGreaterThan(0);
  const planetId = owned[0];
  const { galaxyId } = await planetState(planetId);
  const sun = await grantSunIn(id, galaxyId);
  await parkPlanetAtSun(planetId, sun);
  return { page, id, planetId, galaxyId, sun };
}

test.describe.serial("Salvage", () => {
  test.beforeAll(async () => {
    await resetModuleState();
  });

  test("returns part of what a capture cost, to the planet it took", async ({ browser }) => {
    test.setTimeout(120_000);
    const GARRISON = 1000;
    const SEND = 3000;

    const attacker = await seat(browser);
    const defender = await seat(browser);

    await setTechLevel(attacker.page, attacker.id, TECH.salvage, MAX_UPGRADE_LEVEL);

    // Attacker's own sun brought alongside the defender's, so the launch point is inside a
    // gate the ATTACKER holds and the flight is still short.
    const nearby = await moveSunTo(attacker.sun, defender.sun.x + 3, defender.sun.y);
    await parkPlanetAtSun(attacker.planetId, nearby, 1);
    await execSql(
      `UPDATE planet SET probe_count = ${SEND}, level = 1 WHERE planet_id = ${attacker.planetId}`
    );
    await execSql(
      `UPDATE planet SET probe_count = ${GARRISON}, level = 1 WHERE planet_id = ${defender.planetId}`
    );

    const swarm = await launchAndRead(
      attacker.page,
      attacker.id,
      attacker.planetId,
      defender.planetId,
      SEND
    );
    await waitForArrival(swarm);

    const after = await planetState(defender.planetId);
    expect(hex(after.ownerKey), "the capture did not go through").toBe(attacker.id);

    // Neither side is scaled, so the attacker really spent the garrison it broke. Salvage
    // hands back that share of it.
    const plain = SEND - GARRISON;
    const recovered = Math.round(GARRISON * TECH_SALVAGE_PER_LEVEL * MAX_UPGRADE_LEVEL);
    // A window rather than an equality: the defender goes on producing while the swarm
    // flies, so the garrison actually broken is a probe or two above the seeded one.
    expect(
      after.probes,
      `expected about ${plain + recovered} probes, or ${plain} with no refund`
    ).toBeGreaterThan(plain);
    expect(after.probes).toBeLessThanOrEqual(plain + recovered);
    expect(after.probes).toBeGreaterThan(plain + recovered - 10);
  });

  test("pays nothing to a swarm launched away from a friendly sun", async ({ browser }) => {
    test.setTimeout(120_000);
    const GARRISON = 1000;
    const SEND = 3000;

    const attacker = await seat(browser);
    const defender = await seat(browser);

    await setTechLevel(attacker.page, attacker.id, TECH.salvage, MAX_UPGRADE_LEVEL);

    // Parked beside the DEFENDER's sun: in a radius, but not one the attacker or an ally
    // owns, so the level is bought and the refund withheld.
    await parkPlanetAtSun(attacker.planetId, defender.sun, 3);
    await execSql(
      `UPDATE planet SET probe_count = ${SEND}, level = 1 WHERE planet_id = ${attacker.planetId}`
    );
    await execSql(
      `UPDATE planet SET probe_count = ${GARRISON}, level = 1 WHERE planet_id = ${defender.planetId}`
    );

    const swarm = await launchAndRead(
      attacker.page,
      attacker.id,
      attacker.planetId,
      defender.planetId,
      SEND
    );
    await waitForArrival(swarm);

    const after = await planetState(defender.planetId);
    expect(hex(after.ownerKey), "the capture did not go through").toBe(attacker.id);
    // The plain subtraction, give or take the probes produced mid-flight.
    expect(after.probes, "Salvage paid out outside the attacker's own sun").toBeLessThan(
      SEND - GARRISON + 10
    );
  });
});
