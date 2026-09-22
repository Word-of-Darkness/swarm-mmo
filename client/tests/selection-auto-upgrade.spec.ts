import { test, expect, type Page } from "./helpers/base-test";
import { callAsOwner, enterGame, execSql, focusPlayer, querySql } from "./helpers/test-utils";
import { querySqlAsOwner } from "./helpers/db";
import { MAX_LEVEL } from "../src/constants";

/**
 * Regression for the selection toolbar's Auto button when the selection contains a planet
 * at MAX_LEVEL.
 *
 * A planet at MAX_LEVEL can never hold an `upgrade_automation` row: the server deletes it as
 * stale the moment it is set (`reschedule_planet_automation` in lib.rs). The toolbar's
 * all-or-nothing toggle used to read straight off the raw selection, so one maxed planet in
 * the mix pinned "every selected planet is automated" to false forever — the button could
 * only ever try to set, never clear, and a player with a maxed planet in a group selection
 * had no way to turn auto-upgrade back off for the rest of the group. Reported as
 * "Multiselection and autoupgrade bug".
 */

// One grid cell in world pixels. `focusPlayer` pins the camera at zoom 1, so a cell is also
// 120 screen pixels, the same convention attack-dial.spec.ts uses.
const GRID_UNIT = 120;

// Below HOME_PLANET_START_PROBES (10, in lib.rs) and distinct from it, so a SQL filter on
// probe_count finds exactly the planets `grant_planets` just handed over, and so home stays
// the player's largest holding: `focusPlayer`'s Quick focus centres on that, not on whichever
// owned planet has the most probes, and a granted planet with more probes than home would
// pull the camera onto it instead.
const GARRISON = 3;

// Both granted planets' Auto button, so its title matches whichever verb ("Enable"/"Disable")
// is current without pinning the test to one of them.
const AUTO_BUTTON = '[title$="auto-upgrade on selected planets"]';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

async function waitFor<T>(fn: () => Promise<T>, check: (v: T) => boolean, timeoutMs = 15000): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!check(last) && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 400));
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

/** The level the browser's own cache holds for a planet, or null when it has not arrived. */
async function cachedLevel(page: Page, planetId: string): Promise<number | null> {
  return page.evaluate((id) => {
    /* eslint-disable @typescript-eslint/no-explicit-any -- generated row types */
    const conn = (window as unknown as { __spacetimeDbConn?: any }).__spacetimeDbConn;
    if (!conn) return null;
    const p = [...conn.db.planet.iter()].find((r: any) => String(r.planetId) === id);
    return p ? p.level : null;
    /* eslint-enable @typescript-eslint/no-explicit-any */
  }, planetId);
}

/**
 * A fresh player's home planet plus `count` of the nearest neutral planets, granted via the
 * service-only `grant_planets` reducer with a garrison of `GARRISON` (distinguishable from
 * home's own starting probes). Returns each granted planet's id and its cell offset from
 * home, in grid units, for converting to a screen position after `focusPlayer` centres the
 * camera on home at zoom 1.
 */
async function grantNearHome(
  page: Page,
  count: number,
): Promise<{ homeId: string; granted: { id: string; dx: number; dy: number }[] }> {
  await enterGame(page, { freshIdentity: true });
  const hex = await identityOf(page);

  const home = await waitFor(
    () => querySql(`SELECT planet_id, position_x, position_y FROM planet WHERE owner_key = x'${hex}'`),
    (r) => r.length > 0
  );
  expect(home.length, "a fresh player should hold exactly their home planet").toBe(1);
  const homeId = String(col(home[0], "planet_id", 0));
  const hx = Number(col(home[0], "position_x", 1));
  const hy = Number(col(home[0], "position_y", 2));

  expect(await callAsOwner("grant_planets", [hex, count, GARRISON])).toBe("");
  const rows = await querySql(
    `SELECT planet_id, position_x, position_y FROM planet ` +
      `WHERE owner_key = x'${hex}' AND probe_count = ${GARRISON}`
  );
  expect(rows.length, "grant_planets did not hand over the expected planets").toBe(count);
  const granted = rows.map((r) => ({
    id: String(col(r, "planet_id", 0)),
    dx: Number(col(r, "position_x", 1)) - hx,
    dy: Number(col(r, "position_y", 2)) - hy,
  }));
  return { homeId, granted };
}

test.describe("selection toolbar Auto button with a maxed planet in the selection", () => {
  test("a second press clears the planet below max, leaving the maxed one untouched", async ({ page }) => {
    const { granted } = await grantNearHome(page, 2);
    const [maxed, belowMax] = granted;
    expect(await execSql(`UPDATE planet SET level = ${MAX_LEVEL} WHERE planet_id = ${maxed.id}`)).toBe(true);

    await focusPlayer(page);
    await waitFor(
      async () => ({ maxed: await cachedLevel(page, maxed.id), belowMax: await cachedLevel(page, belowMax.id) }),
      (v) => v.maxed === MAX_LEVEL && v.belowMax !== null,
      15000
    );

    const box = (await page.locator("canvas").boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const screenOf = (p: { dx: number; dy: number }) => ({
      x: centre.x + p.dx * GRID_UNIT,
      y: centre.y + p.dy * GRID_UNIT,
    });

    // Select both granted planets, not home: a clean two-planet selection, one of them
    // already maxed.
    await page.keyboard.down("Control");
    for (const p of [maxed, belowMax]) {
      const at = screenOf(p);
      await page.mouse.click(at.x, at.y);
    }
    await page.keyboard.up("Control");
    await expect(
      page.getByText("2 planets selected"),
      "the two granted planets were not both selected"
    ).toBeVisible({ timeout: 10000 });

    const autoButton = page.locator(AUTO_BUTTON);
    const autoRowCount = async (planetId: string) =>
      (await querySqlAsOwner(`SELECT planet_id FROM upgrade_automation WHERE planet_id = ${planetId}`)).length;

    // First press: the maxed planet can never hold the row (the server drops it as stale),
    // so only the planet below max gets one.
    await autoButton.click();
    await expect.poll(() => autoRowCount(belowMax.id), { timeout: 10000 }).toBe(1);
    expect(await autoRowCount(maxed.id), "the maxed planet should never hold an upgrade_automation row").toBe(0);
    await expect(autoButton, "Auto should read active once the eligible planet is automated")
      .toHaveAttribute("aria-pressed", "true");

    // This is the regression: with the maxed planet still in the selection, a second press
    // has to clear the automation it actually set, not try to set it again.
    await autoButton.click();
    await expect.poll(() => autoRowCount(belowMax.id), { timeout: 10000 }).toBe(0);
    await expect(autoButton, "Auto should read inactive once cleared").toHaveAttribute("aria-pressed", "false");
  });

  test("Auto is disabled when every selected planet is already at max level", async ({ page }) => {
    const { granted } = await grantNearHome(page, 1);
    const [maxed] = granted;
    expect(await execSql(`UPDATE planet SET level = ${MAX_LEVEL} WHERE planet_id = ${maxed.id}`)).toBe(true);

    await focusPlayer(page);
    await waitFor(() => cachedLevel(page, maxed.id), (level) => level === MAX_LEVEL, 15000);

    const box = (await page.locator("canvas").boundingBox())!;
    const at = {
      x: box.x + box.width / 2 + maxed.dx * GRID_UNIT,
      y: box.y + box.height / 2 + maxed.dy * GRID_UNIT,
    };
    await page.keyboard.down("Control");
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up("Control");
    await expect(page.getByText("1 planet selected"), "the maxed planet was not selected").toBeVisible({
      timeout: 10000,
    });

    await expect(
      page.locator(AUTO_BUTTON),
      "Auto should be disabled with nothing in the selection eligible to toggle"
    ).toBeDisabled();
  });
});
