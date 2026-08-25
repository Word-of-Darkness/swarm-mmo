/**
 * Terraforming: planet levels cost less inside a friendly sun's radius.
 *
 * The curve is pinned by `terraforming_*` in server/spacetimedb/src/tests.rs. What only shows
 * up end to end is that every path that prices a level agrees on the discounted number — the
 * reducer that charges it, and the automation scheduler that waits for it. A discount the
 * scheduler did not know about would leave automation waiting for probes the upgrade no
 * longer needs, which no pure test can catch.
 *
 * `z-` prefixed and resetting: it grants suns and moves bodies.
 */
import { test, expect } from "./helpers/base-test";
import {
  callAsPlayer,
  enterGame,
  resetModuleState,
} from "./helpers/test-utils";
import { col, execSql, identityOf, querySqlAsOwner, scheduleAtMs } from "./helpers/db";
import {
  TECH,
  grantSunIn,
  parkPlanetAtSun,
  planetState,
  planetsOf,
  setTechLevel,
  techLevels,
} from "./helpers/tech";
import {
  MAX_UPGRADE_LEVEL,
  constructionInterval,
  productionPerTick,
  upgradeCost,
  upgradeCostAtTerraforming,
} from "../src/constants";

/** The level under test. `upgradeCost(1)` is the figure the wiki quotes. */
const LEVEL = 1;

test.describe.serial("Terraforming", () => {
  let page: import("@playwright/test").Page;
  let me: string;
  let planetId: number;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    await resetModuleState();
    page = await (await browser.newContext()).newPage();
    await enterGame(page, { freshIdentity: true });
    me = await identityOf(page);
    planetId = (await planetsOf(me))[0];
    const sun = await grantSunIn(me, (await planetState(planetId)).galaxyId);
    await parkPlanetAtSun(planetId, sun);
    await setTechLevel(page, me, TECH.terraforming, MAX_UPGRADE_LEVEL);
  });

  test("names and charges the discounted price, not the base one", async () => {
    const full = upgradeCost(LEVEL);
    const discounted = upgradeCostAtTerraforming(full, MAX_UPGRADE_LEVEL);
    expect(discounted, "the discount should be worth testing").toBeLessThan(full);

    // Asserted through the refusal's own message rather than by seeding one probe short.
    // Seeding `probe_count` over SQL does not move `last_update_tick`, so the planet goes on
    // accruing production against its old tick: a garrison placed exactly one under the bar
    // can be topped over it by a single tick landing mid-test, and the assertion would then
    // pass or fail on how busy the machine was. What the server names as the price cannot
    // drift that way.
    await execSql(`UPDATE planet SET level = ${LEVEL}, probe_count = 0 WHERE planet_id = ${planetId}`);
    const refused = await callAsPlayer(page, "upgrade_planet", [planetId]);
    const need = refused.match(/Need (\d+) but have/);
    expect(need, `unexpected upgrade error: ${refused}`).not.toBeNull();
    expect(Number(need![1]), "the reducer quoted the undiscounted price").toBe(discounted);

    // And the discounted price really buys the level, which the full price would not have.
    await execSql(
      `UPDATE planet SET level = ${LEVEL}, probe_count = ${discounted} WHERE planet_id = ${planetId}`
    );
    expect(await callAsPlayer(page, "upgrade_planet", [planetId])).toBe("");

    const after = await planetState(planetId);
    expect(after.level, "the level was not bought").toBe(LEVEL + 1);
    // A window, for the production reason above: what matters is that the charge was the
    // discounted price and not the full one, which would have left nothing to buy with.
    expect(after.probes, "more than the discounted price was charged").toBeLessThan(
      full - discounted
    );
  });

  test("upgrade automation waits for the discounted price, not the old one", async () => {
    // The half a pure test cannot reach. `schedule_automation` writes down when it expects
    // the planet to afford its next level; if the discount stopped at the reducer, that
    // moment would be the one the undiscounted price implies and automation would sit idle
    // past the point it could have fired.
    await execSql(
      `UPDATE planet SET level = ${LEVEL}, probe_count = 0 WHERE planet_id = ${planetId}`
    );
    expect(await callAsPlayer(page, "set_upgrade_automation", [planetId])).toBe("");

    const rows = await querySqlAsOwner(
      `SELECT scheduled_id, scheduled_at FROM planet_automation_schedule WHERE planet_id = ${planetId}`
    );
    expect(rows.length, "automation scheduled nothing").toBe(1);
    const { tickMs } = await planetState(planetId);
    const delay = scheduleAtMs(col(rows[0], "scheduled_at", 1)) - tickMs;

    const discounted = upgradeCostAtTerraforming(upgradeCost(LEVEL), MAX_UPGRADE_LEVEL);
    const ticks = Math.ceil(discounted / productionPerTick(LEVEL));
    // Against the planet's real interval, not the base one: the tree unlocks Terraforming
    // behind Construction, so this player necessarily has a level of it and the planet ticks
    // faster than an unboosted one. Reading the level rather than assuming it keeps the
    // assertion about Terraforming.
    const interval = constructionInterval((await techLevels(me)).construction);
    expect(delay, "automation is waiting for the undiscounted price").toBe(ticks * interval);
  });
});
