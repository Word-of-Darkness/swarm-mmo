/**
 * Assault: the attacker's mirror of Defense.
 *
 * The maths is pinned by `planet_combat_assault_*` in server/spacetimedb/src/tests.rs and by
 * combat.test.ts on the client. What only shows up end to end is that the level is resolved
 * from where the swarm LAUNCHED rather than where it lands — a distinction no pure test can
 * make, because the gate needs a real sun, a real launch point and a real arrival.
 *
 * `z-` prefixed and resetting: it grants suns and moves bodies.
 */
import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";
import { execSql, hex, identityOf } from "./helpers/db";
import {
  TECH,
  grantSunIn,
  moveSunTo,
  launchAndRead,
  parkPlanetAtSun,
  planetState,
  planetsOf,
  setTechLevel,
  waitForArrival,
  type ParkedSun,
} from "./helpers/tech";
import { MAX_UPGRADE_LEVEL, TECH_ASSAULT_PER_LEVEL } from "../src/constants";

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

test.describe.serial("Assault", () => {
  test.beforeAll(async () => {
    await resetModuleState();
  });

  test("lets a send that would otherwise bounce take the planet", async ({ browser }) => {
    // Two real flights, so the default budget cannot hold it.
    test.setTimeout(150_000);
    const GARRISON = 1000;
    // Comfortably under the garrison and comfortably over what Assault 100 needs, so the
    // probes the defender makes mid-flight cannot decide it either way.
    const SEND = 600;

    const attacker = await seat(browser);
    const defender = await seat(browser);

    // The defender is parked at its OWN sun, so it holds no Defense level but does sit in a
    // gate — this test is about the attacker's half only.
    await execSql(
      `UPDATE planet SET probe_count = ${GARRISON}, level = 1 WHERE planet_id = ${defender.planetId}`
    );
    await execSql(
      `UPDATE planet SET probe_count = 10000, level = 1 WHERE planet_id = ${attacker.planetId}`
    );

    // Attacker still at their own sun, one grid unit from the defender's planet. Both being
    // in gates is the realistic case, and it is the attacker's own sun that grants Assault.
    await parkPlanetAtSun(attacker.planetId, defender.sun, 3);

    // Without Assault the send bounces.
    const bounced = await launchAndRead(
      attacker.page,
      attacker.id,
      attacker.planetId,
      defender.planetId,
      SEND
    );
    await waitForArrival(bounced);
    expect(
      hex((await planetState(defender.planetId)).ownerKey),
      "a send well under the garrison took the planet"
    ).toBe(defender.id);

    // The attacker's planet is out of its own sun's radius now, so put the level on and the
    // planet back beside a sun the ATTACKER holds before the second send. The sun comes to
    // the planet rather than the other way round: granted suns are galaxies apart, and a
    // flight between two of them would outlast any budget this test could be given.
    await setTechLevel(attacker.page, attacker.id, TECH.assault, MAX_UPGRADE_LEVEL);
    const nearby = await moveSunTo(attacker.sun, defender.sun.x + 3, defender.sun.y);
    await parkPlanetAtSun(attacker.planetId, nearby, 1);
    await execSql(
      `UPDATE planet SET probe_count = 10000 WHERE planet_id = ${attacker.planetId}`
    );
    await execSql(
      `UPDATE planet SET probe_count = ${GARRISON} WHERE planet_id = ${defender.planetId}`
    );

    const multiplier = 1 + TECH_ASSAULT_PER_LEVEL * MAX_UPGRADE_LEVEL;
    expect(SEND * multiplier, "the send has to clear the garrison once weighted").toBeGreaterThan(
      GARRISON
    );

    const taken = await launchAndRead(
      attacker.page,
      attacker.id,
      attacker.planetId,
      defender.planetId,
      SEND
    );
    await waitForArrival(taken);

    const after = await planetState(defender.planetId);
    expect(hex(after.ownerKey), "Assault did not carry the same send through").toBe(attacker.id);
    // The survivors divide back out by the attacker's own multiplier, so a captured planet
    // never holds more probes than were actually sent.
    expect(after.probes, "Assault landed more probes than were sent").toBeLessThanOrEqual(SEND);
  });

  test("does not apply to a swarm launched away from a friendly sun", async ({ browser }) => {
    test.setTimeout(120_000);
    const GARRISON = 1000;
    const SEND = 600;

    const attacker = await seat(browser);
    const defender = await seat(browser);

    await setTechLevel(attacker.page, attacker.id, TECH.assault, MAX_UPGRADE_LEVEL);

    // The attacker is parked beside the DEFENDER's sun. It is in a sun's radius, just not
    // one it or an ally owns, which is exactly the case the gate exists to refuse. Level
    // bought, bonus withheld.
    await parkPlanetAtSun(attacker.planetId, defender.sun, 3);
    await execSql(
      `UPDATE planet SET probe_count = 10000, level = 1 WHERE planet_id = ${attacker.planetId}`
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

    expect(
      hex((await planetState(defender.planetId)).ownerKey),
      "Assault applied to a swarm launched outside the attacker's own sun"
    ).toBe(defender.id);
  });
});
