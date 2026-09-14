/**
 * A planet's attack-automation floor rises with its own level (`ATTACK_AUTOMATION_THRESHOLD_MIN
 * * level`), so a level-10 planet cannot be held to the flat 100-probe minimum a level-1 one
 * can. The setter side of that is pinned in `reducer-guards.spec.ts`.
 *
 * What only an end-to-end run can show is the other half: a row written while the planet
 * was still level 1 — the shape every automation set before this floor existed, or set
 * on a planet that has since grown, is in — has its EFFECTIVE threshold re-derived at
 * schedule time too, not just refused at set time. `effective_planet_attack_threshold`
 * re-floors it on every firing, the same way it already re-floors a stored threshold
 * against a border toll that has since risen.
 */
import { test, expect } from "./helpers/base-test";
import { callAsPlayer, enterGame, execSql, querySql } from "./helpers/test-utils";
import { col, identityOf, querySqlAsOwner, scheduleAtMs, UNOWNED_KEY } from "./helpers/db";
import { planetState } from "./helpers/tech";
import { PRODUCTION_INTERVAL_MS, productionPerTick } from "../src/constants";

const ATTACK_AUTOMATION_THRESHOLD_MIN = 100;
const LEVEL = 5;

test("an automation set at level 1 fires at the raised floor once its planet has grown", async ({
  page,
}) => {
  await enterGame(page, { freshIdentity: true });
  const hex = await identityOf(page);

  const mine = await querySql(`SELECT planet_id FROM planet WHERE owner_key = x'${hex}'`);
  expect(mine.length, "the player owns no planet").toBeGreaterThan(0);
  const homeId = Number(col(mine[0], "planet_id", 0));

  const free = await querySql(
    `SELECT planet_id FROM planet WHERE owner_key = x'${UNOWNED_KEY}' LIMIT 1`,
  );
  expect(free.length, "the galaxy has no neutral planet").toBeGreaterThan(0);
  const targetId = Number(col(free[0], "planet_id", 0));

  // Set at level 1, where the flat minimum and the level floor coincide — exactly the row
  // a player who never touches the dial again is left holding.
  expect(
    await callAsPlayer(page, "set_attack_automation", [homeId, targetId, ATTACK_AUTOMATION_THRESHOLD_MIN]),
  ).toBe("");

  // The planet grows without the automation being re-set, the ordinary way this happens:
  // an upgrade, automated or not, never touches `attack_automation`. Probes are seeded
  // above the stored 100 but below the level-5 floor (500), so a scheduler still reading
  // the stored value would wait for nothing more.
  const seededProbes = 300;
  expect(
    await execSql(`UPDATE planet SET level = ${LEVEL}, probe_count = ${seededProbes} WHERE planet_id = ${homeId}`),
  ).toBe(true);

  // Trigger a reschedule without touching the attack automation or leaving a residual
  // upgrade one: both upgrade-automation setters reschedule unconditionally, and clearing
  // immediately after leaves the row exactly as this test found it.
  expect(await callAsPlayer(page, "set_upgrade_automation", [homeId])).toBe("");
  expect(await callAsPlayer(page, "clear_upgrade_automation", [homeId])).toBe("");

  const rows = await querySqlAsOwner(
    `SELECT scheduled_id, scheduled_at FROM planet_automation_schedule WHERE planet_id = ${homeId}`,
  );
  expect(rows.length, "automation scheduled nothing — it fired early, at the stale stored threshold").toBe(1);

  const { tickMs, probes } = await planetState(homeId);
  expect(probes, "the reschedule must not have fired the automation").toBe(seededProbes);
  const delay = scheduleAtMs(col(rows[0], "scheduled_at", 1)) - tickMs;

  const levelFloor = ATTACK_AUTOMATION_THRESHOLD_MIN * LEVEL;
  const probesNeeded = levelFloor - seededProbes;
  const ticks = Math.ceil(probesNeeded / productionPerTick(LEVEL));
  expect(delay, "automation is waiting for the stale stored threshold, not the level floor").toBe(
    ticks * PRODUCTION_INTERVAL_MS,
  );

  await callAsPlayer(page, "clear_attack_automation", [homeId]);
});
