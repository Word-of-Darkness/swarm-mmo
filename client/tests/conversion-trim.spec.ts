import { test, expect, type Page } from "./helpers/base-test";
import { callAsPlayer, enterGame, execSql, querySql } from "./helpers/test-utils";

// A send is trimmed to what converts: probes above the last whole super-probe would be
// debited and destroyed on arrival, so they stay at the source. The arithmetic is unit-
// tested (src/launchSpec.test.ts pins `lossFreePayload` over its rounding boundaries, and
// the Rust twin is pinned against it by shared/fixtures/launch-spec.json). What only an end-to-end
// run can show is that the reducer really debits the trimmed count and leaves the rest on
// the planet.
const SUPERPROBE_COST = 100;
// 543 is deliberately not a multiple: 500 leaves as 5 super-probes and 43 stay home.
const SOURCE_PROBES = 543;
const TRIMMED = 500;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

async function waitFor<T>(fn: () => Promise<T>, check: (v: T) => boolean, timeoutMs = 15000): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!check(last) && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 300));
    last = await fn();
  }
  return last;
}

async function identityOf(page: Page): Promise<string> {
  const hex = await page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity || ""
  );
  expect(hex, "page never resolved an identity").toBeTruthy();
  return hex;
}

/** The player's home planet and a sun in the same galaxy, so no border toll applies. */
async function homeAndSun(page: Page) {
  await enterGame(page, { freshIdentity: true });
  const hex = await identityOf(page);
  const mine = await waitFor(
    () => querySql(`SELECT planet_id, galaxy_id FROM planet WHERE owner_key = x'${hex}'`),
    (r) => r.length > 0
  );
  // Numbers, not strings: the reducer endpoint types these columns as u64 and rejects a
  // quoted id outright.
  const homeId = Number(col(mine[0], "planet_id", 0));
  const galaxyId = Number(col(mine[0], "galaxy_id", 1));

  const suns = await querySql(`SELECT sun_id FROM sun2 WHERE galaxy_id = ${galaxyId}`);
  expect(suns.length, "the home galaxy has no sun to attack").toBeGreaterThan(0);
  return { homeId, sunId: Number(col(suns[0], "sun_id", 0)) };
}

test.describe("Conversion trim", () => {
  test("a send at a sun leaves as whole super-probes and the rest stays home", async ({ page }) => {
    const { homeId, sunId } = await homeAndSun(page);
    // Scoped to this player's swarms for the reason the relay test below gives: every test
    // here spawns into the same world, and since a new player only ever spawns into a galaxy
    // whose shield still holds, they all land in the SAME galaxy and pick the same sun. An
    // earlier launch is very likely still in flight at it.
    const mine = await identityOf(page);

    expect(await execSql(`UPDATE planet SET probe_count = ${SOURCE_PROBES} WHERE planet_id = ${homeId}`)).toBe(true);
    // The whole stockpile, which is not a whole number of super-probes.
    expect(await callAsPlayer(page, "launch_swarm_at_sun", [homeId, sunId, SOURCE_PROBES])).toBe("");

    const swarms = await waitFor(
      () => querySql(
        `SELECT swarm_id, probe_count FROM swarm WHERE target_sun_id = ${sunId} AND owner_id = x'${mine}'`
      ),
      (rows) => rows.length > 0
    );
    expect(swarms.length, "the launch never produced a swarm").toBe(1);
    expect(
      Number(col(swarms[0], "probe_count", 1)),
      "the swarm carried probes the conversion would have destroyed"
    ).toBe(TRIMMED);

    // The remainder was never debited. Level-1 production adds about one probe a minute, so
    // the floor is exact and the ceiling allows for the seconds this test takes.
    const left = await querySql(`SELECT probe_count FROM planet WHERE planet_id = ${homeId}`);
    const kept = Number(col(left[0], "probe_count", 0));
    expect(kept, "the source did not keep the untrimmed remainder").toBeGreaterThanOrEqual(
      SOURCE_PROBES - TRIMMED
    );
    expect(kept, "the source kept more than one whole conversion").toBeLessThan(SUPERPROBE_COST);
  });

  test("a payload under one whole super-probe is still refused", async ({ page }) => {
    const { homeId, sunId } = await homeAndSun(page);

    expect(await execSql(`UPDATE planet SET probe_count = 99 WHERE planet_id = ${homeId}`)).toBe(true);
    // Trimming only ever removes probes, so it must not turn a refusal into a launch of
    // nothing: below the floor the reducer still says so.
    const err = await callAsPlayer(page, "launch_swarm_at_sun", [homeId, sunId, 99]);
    expect(err, "a payload under the conversion floor was accepted").not.toBe("");
    // The planet is the assertion, not the sun's incoming swarms: another test's swarm can
    // still be in flight at the same sun, and a refused launch is one that debits nothing.
    const left = await querySql(`SELECT probe_count FROM planet WHERE planet_id = ${homeId}`);
    expect(Number(col(left[0], "probe_count", 0)), "a refused launch debited the source").toBe(99);
  });

  // A relay fires unattended, so it is where an untrimmed garrison would have leaked the
  // most: it used to drain the planet in full and lose the part above the last whole
  // super-probe on every firing. Setting the automation while the stockpile is already over
  // the threshold fires it inside the same transaction (`reschedule_planet_automation`
  // materializes and then launches), so there is nothing to wait for.
  test("a relay at a sun is trimmed like a manual send", async ({ page }) => {
    const { homeId, sunId } = await homeAndSun(page);
    // Scoped to this player's swarms, not the sun's: every test in this file spawns into
    // the same world and the home galaxy has one sun, so another test's launch is very
    // likely still in flight at the same target.
    const mine = await identityOf(page);

    expect(await execSql(`UPDATE planet SET probe_count = ${SOURCE_PROBES} WHERE planet_id = ${homeId}`)).toBe(true);
    expect(
      await callAsPlayer(page, "set_planet_sun_attack_automation", [homeId, sunId, SUPERPROBE_COST])
    ).toBe("");

    const swarms = await waitFor(
      () => querySql(
        `SELECT swarm_id, probe_count FROM swarm WHERE target_sun_id = ${sunId} AND owner_id = x'${mine}'`
      ),
      (rows) => rows.length > 0
    );
    expect(swarms.length, "the relay never fired").toBe(1);
    expect(
      Number(col(swarms[0], "probe_count", 1)),
      "the relay sent probes the conversion would have destroyed"
    ).toBe(TRIMMED);

    // Same bracket as the manual send above: the remainder stays and counts toward the
    // next firing rather than being burned on a timer.
    const left = await querySql(`SELECT probe_count FROM planet WHERE planet_id = ${homeId}`);
    const kept = Number(col(left[0], "probe_count", 0));
    expect(kept, "the relay drained the remainder too").toBeGreaterThanOrEqual(
      SOURCE_PROBES - TRIMMED
    );
    expect(kept, "the relay held back more than one whole conversion").toBeLessThan(SUPERPROBE_COST);
  });
});
