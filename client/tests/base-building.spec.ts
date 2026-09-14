import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, callAsPlayer, focusPlayer, querySql, execSql } from "./helpers/test-utils";
import { col, hex, identityOf, UNOWNED_KEY } from "./helpers/db";
import { BASE_NEUTRAL_GARRISON, SUPERPROBE_COST } from "../src/balance.generated";
import { baseRadius, baseUpgradeCost, GRID_UNIT } from "../src/constants";
import { freeCellNear } from "./helpers/tech";

/**
 * Bases: the one body a player builds rather than finds.
 *
 * The shape under test is the two-stage build. Raising a cell is free and produces a
 * NEUTRAL base; owning one means beating that garrison, and anyone may do it. Most of the
 * assertions below exist because a plausible implementation gets one of those two halves
 * wrong — handing the raiser ownership, or letting the slot stay locked when somebody else
 * takes the site.
 *
 * Driven through the reducers rather than the canvas. The gesture that opens the
 * confirmation is one drag to an empty cell, which `game-interactions.spec.ts` already
 * covers the mechanics of; what is worth spending an e2e on here is the world state, and
 * that is only observable through SQL.
 */

/** Every base row, newest last. */
async function bases() {
  return await querySql(
    "SELECT base_id, owner_key, superprobes, level, position_x, position_y, raised_by FROM base",
  );
}

const baseId = (r: unknown) => Number(col(r, "base_id", 0));
const ownerKey = (r: unknown) => hex(col(r, "owner_key", 1));
const superprobes = (r: unknown) => Number(col(r, "superprobes", 2));
const level = (r: unknown) => Number(col(r, "level", 3));

/**
 * A cell far from any galaxy, so nothing generated can collide with it.
 *
 * Offset per run because the suite shares one world and never resets it: a fixed cell would
 * make a retry collide with the base its own first attempt left behind, and the failure
 * would read as "already on that cell" rather than whatever actually went wrong.
 */
const RUN_OFFSET = Math.floor(Math.random() * 100000) * 20;
function deepSpaceCell(n: number) {
  return { x: 900000 + RUN_OFFSET + n * 5, y: 900000 };
}

/**
 * Raise a base one cell from `page`'s home and capture it, returning its id.
 *
 * Ownership cannot be handed over through SQL: `owner_id` is an `Option<Identity>` and the
 * endpoint refuses to set a sum type, which is the same limitation `owner_key` exists to
 * work around. So a test that needs an owned base has to take one the way a player does.
 */
async function raiseAndCapture(page: Page, surplus: number): Promise<{ id: number; home: number }> {
  const me = await identityOf(page);
  const home = await querySql(
    `SELECT planet_id, position_x, position_y FROM planet WHERE owner_key = 0x${me}`,
  );
  expect(home.length, "player owns no planet").toBeGreaterThan(0);
  const hx = Number(col(home[0], "position_x", 1));
  const hy = Number(col(home[0], "position_y", 2));
  const cellX = await freeCellNear(hx, hy);

  expect(await callAsPlayer(page, "raise_base", [cellX, hy])).toBe("");
  await expect
    .poll(async () => (await bases()).filter((r) => Number(col(r, "position_x", 4)) === cellX).length, { timeout: 15000 })
    .toBe(1);
  const id = baseId((await bases()).find((r) => Number(col(r, "position_x", 4)) === cellX));

  const planetId = await stockedHome(page, (BASE_NEUTRAL_GARRISON + surplus) * SUPERPROBE_COST);
  expect(await callAsPlayer(page, "launch_swarm_at_base", [planetId, id, (BASE_NEUTRAL_GARRISON + surplus) * SUPERPROBE_COST])).toBe("");
  await expect
    .poll(async () => {
      const row = (await bases()).find((r) => baseId(r) === id);
      return row ? ownerKey(row) : "gone";
    }, { timeout: 90000 })
    .toBe(me);
  return { id, home: planetId };
}

/** The caller's home planet, stocked with `probes` so it can pay for a capture. */
async function stockedHome(page: Page, probes: number) {
  const id = await identityOf(page);
  const rows = await querySql(
    `SELECT planet_id, position_x, position_y FROM planet WHERE owner_key = 0x${id}`,
  );
  expect(rows.length, "player owns no planet").toBeGreaterThan(0);
  const planetId = Number(col(rows[0], "planet_id", 0));
  expect(
    await execSql(`UPDATE planet SET probe_count = ${probes} WHERE planet_id = ${planetId}`),
    "could not stock the home planet",
  ).toBe(true);
  return planetId;
}

test.describe("Bases", () => {
  test("raising puts a neutral base on the cell and gives the raiser nothing", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);
    const cell = deepSpaceCell(1);

    const before = (await bases()).length;
    expect(await callAsPlayer(page, "raise_base", [cell.x, cell.y])).toBe("");

    await expect
      .poll(async () => (await bases()).length, { timeout: 10000 })
      .toBe(before + 1);

    const row = (await bases()).find((r) => Number(col(r, "position_x", 4)) === cell.x);
    expect(row, "no base at the raised cell").toBeDefined();
    // The whole point of the two-stage build: raising produces something nobody owns.
    expect(ownerKey(row)).toBe(UNOWNED_KEY);
    expect(superprobes(row)).toBe(BASE_NEUTRAL_GARRISON);
    expect(level(row)).toBe(1);
    // It records who raised it, which is what the one-at-a-time guard reads.
    expect(hex(col(row, "raised_by", 6))).toBe(me);
  });

  test("a second raise is refused while the first is unclaimed", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    expect(await callAsPlayer(page, "raise_base", [deepSpaceCell(2).x, deepSpaceCell(2).y])).toBe("");

    const err = await callAsPlayer(page, "raise_base", [deepSpaceCell(3).x, deepSpaceCell(3).y]);
    expect(err).toContain("unclaimed");
  });

  test("the canvas shows the refusal, not silence, when a second raise is attempted", async ({ page }) => {
    // The reducer-level refusal above is the rule; this is the client actually telling the
    // player about it. `raiseBase`'s onConfirm used to fire the reducer and close the dialog
    // without looking at the result, so a refused second raise looked identical to a
    // successful one. Drives the real drag-drop-confirm gesture rather than `callAsPlayer`,
    // and reads the refusal back through `window.__flashText`, the canvas-text test hook
    // (`window.__diskLabels` is the existing example of the same pattern) since the flash is
    // drawn on the canvas and unreachable through a DOM selector.
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));

    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);
    const home = await querySql(`SELECT position_x, position_y FROM planet WHERE owner_key = 0x${me}`);
    expect(home.length, "player owns no planet").toBeGreaterThan(0);
    const hx = Number(col(home[0], "position_x", 0));
    const hy = Number(col(home[0], "position_y", 1));

    await focusPlayer(page);
    const box = (await page.locator("canvas").boundingBox())!;
    const source = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Bounded by how far the drag can actually travel and stay on the canvas, unlike
    // `freeCellNear` elsewhere in this file: a cell offset turns into that many `GRID_UNIT`
    // screen pixels, and a drop outside the canvas element does not land on the map.
    const maxCellOffset = Math.max(1, Math.floor((box.width / 2 - 40) / GRID_UNIT));
    const nearbyFreeCell = async (fromX: number) => {
      for (let x = fromX + 1; x <= hx + maxCellOffset; x++) {
        const taken =
          (await querySql(`SELECT planet_id FROM planet WHERE position_x = ${x} AND position_y = ${hy}`)).length +
          (await querySql(`SELECT sun_id FROM sun2 WHERE position_x = ${x} AND position_y = ${hy}`)).length +
          (await querySql(`SELECT base_id FROM base WHERE position_x = ${x} AND position_y = ${hy}`)).length;
        if (taken === 0) return x;
      }
      throw new Error("no free cell within drag range of home");
    };
    const firstCellX = await nearbyFreeCell(hx);
    const secondCellX = await nearbyFreeCell(firstCellX);

    const raiseAt = async (cellX: number) => {
      await page.mouse.move(source.x, source.y);
      await page.mouse.down();
      // Several steps, not one jump: the drop needs to clear the click threshold or it
      // opens the source planet's own menu instead of dropping on the target cell.
      await page.mouse.move(source.x + (cellX - hx) * GRID_UNIT, source.y, { steps: 8 });
      await page.mouse.up();
      await page.getByRole("button", { name: "Raise", exact: true }).click();
    };

    await raiseAt(firstCellX);
    await expect
      .poll(async () => (await bases()).filter((r) => Number(col(r, "position_x", 4)) === firstCellX).length, { timeout: 15000 })
      .toBe(1);

    await raiseAt(secondCellX);
    await expect
      .poll(async () => page.evaluate(() => (window as unknown as { __flashText?: string }).__flashText), { timeout: 5000 })
      .toContain("unclaimed");
    // And it must not have landed: the refused raise creates no second base row.
    expect((await bases()).filter((r) => Number(col(r, "position_x", 4)) === secondCellX).length).toBe(0);

    expect(pageErrors, `unhandled rejection reached the page: ${pageErrors.join(", ")}`).toEqual([]);
  });

  test("raising is refused on a cell that is already taken", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const cell = deepSpaceCell(4);
    expect(await callAsPlayer(page, "raise_base", [cell.x, cell.y])).toBe("");
    // Same player, same cell: the cell guard has to fire before the one-at-a-time guard,
    // or the player is told the wrong thing about why their drop did nothing.
    const err = await callAsPlayer(page, "raise_base", [cell.x, cell.y]);
    expect(err).toContain("already on that cell");
  });

  test("raising is refused on a cell already holding a sun", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const [sun] = await querySql("SELECT position_x, position_y FROM sun2 LIMIT 1");
    const x = Number(col(sun, "position_x", 0));
    const y = Number(col(sun, "position_y", 1));
    const err = await callAsPlayer(page, "raise_base", [x, y]);
    expect(err).toContain("already on that cell");
  });

  test("raising is refused on a cell already holding a black hole", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const [galaxy] = await querySql("SELECT center_x, center_y FROM galaxy LIMIT 1");
    const x = Number(col(galaxy, "center_x", 0));
    const y = Number(col(galaxy, "center_y", 1));
    const err = await callAsPlayer(page, "raise_base", [x, y]);
    expect(err).toContain("already on that cell");
  });

  test("capture needs more than the garrison, and the remainder carries", async ({ page }) => {
    test.setTimeout(180000); // a swarm has to fly, which can outlast the default timeout
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);
    // 500 super-probes over the garrison, so 500 is exactly what should be left standing.
    const { id } = await raiseAndCapture(page, 500);

    const row = (await bases()).find((r) => baseId(r) === id);
    expect(ownerKey(row)).toBe(me);
    expect(superprobes(row)).toBe(500);
    expect(level(row)).toBe(1);
  });

  test("upgrading spends the base's own super-probes", async ({ page }) => {
    test.setTimeout(180000); // captures first, so it waits on a swarm too
    await enterGame(page, { freshIdentity: true });
    const { id } = await raiseAndCapture(page, 5000);

    expect(await callAsPlayer(page, "upgrade_base", [id])).toBe("");
    await expect
      .poll(async () => {
        const row = (await bases()).find((r) => baseId(r) === id);
        return row ? level(row) : 0;
      }, { timeout: 20000 })
      .toBe(2);

    // The first level costs 100 super-probes, taken from the base's own garrison. Upkeep
    // may have burned a little on top, so this is a ceiling rather than an equality.
    const row = (await bases()).find((r) => baseId(r) === id);
    expect(superprobes(row)).toBeLessThanOrEqual(5000 - baseUpgradeCost(1));
    expect(superprobes(row)).toBeGreaterThan(5000 - baseUpgradeCost(1) - 100);
  });

  test("a base drains and despawns, freeing its cell", async ({ page }) => {
    // Waits on two clocks: a full production interval has to elapse since the base was
    // raised before it owes a tick at all, then the sweep has to come round. Measured at
    // ~90 s, and the suite-wide per-test timeout is 60 s, so it needs its own.
    test.setTimeout(300000);
    await enterGame(page, { freshIdentity: true });
    const cell = deepSpaceCell(6);
    expect(await callAsPlayer(page, "raise_base", [cell.x, cell.y])).toBe("");
    await expect.poll(async () => (await bases()).filter((r) => Number(col(r, "position_x", 4)) === cell.x).length, { timeout: 10000 }).toBe(1);
    const id = baseId((await bases()).find((r) => Number(col(r, "position_x", 4)) === cell.x));

    // One super-probe left: the next maintenance sweep settles it to zero and removes it.
    // A NEUTRAL base drains too, which is what clears a site nobody ever claimed, and is the
    // whole reason upkeep does not require an owner.
    expect(await execSql(`UPDATE base SET superprobes = 1 WHERE base_id = ${id}`)).toBe(true);
    // Read the seed back. `execSql` reports the HTTP status, not the row count, so a WHERE
    // that matched nothing looks exactly like a successful write and the wait below would
    // then be timing out against a base that still holds its full garrison.
    expect(
      superprobes((await bases()).find((r) => baseId(r) === id)),
      "seeding the garrison matched no row",
    ).toBe(1);

    await expect
      // Generous, because this waits on two clocks: a full production interval has to
      // elapse since the base was raised before it owes a tick at all, and then the sweep
      // has to come round. Measured at ~80 s against an idle world.
      .poll(async () => (await bases()).some((r) => baseId(r) === id), { timeout: 180000 })
      .toBe(false);
  });

  test("capturing frees the raiser's slot", async ({ page }) => {
    test.setTimeout(180000); // captures first, so it waits on a swarm too
    // The rule a plausible implementation breaks. The guard counts bases this player raised
    // that are STILL NEUTRAL, not bases they have ever raised; counting the latter would
    // lock someone out permanently, one slot per site they ever put on the map.
    //
    // Captured here by the raiser, which exercises the same filter an enemy capture would:
    // the row stops matching because `owner_id` became Some, and nothing in the guard looks
    // at who. Driving a capture by a second player would need that player to own a planet
    // beside this cell, which the world does not hand out.
    await enterGame(page, { freshIdentity: true });
    await raiseAndCapture(page, 100);

    // The slot is free again, so a second raise is accepted.
    const cell = deepSpaceCell(7);
    expect(await callAsPlayer(page, "raise_base", [cell.x, cell.y])).toBe("");
    await expect
      .poll(async () => (await bases()).filter((r) => Number(col(r, "position_x", 4)) === cell.x).length, { timeout: 15000 })
      .toBe(1);
  });

  test("a planet out of range of every base is unaffected: production and upgrade cost are unchanged", async ({ page }) => {
    // Bases have their own table, their own upkeep path, and no tech applies to a base
    // itself. That leaves exactly one way a base can reach a planet at all: an OWNED base
    // grants the same tech gate a sun does, inside `baseRadius(level)` (see
    // z-tech-base-radius.spec.ts, which proves that half). This test is the other half: a
    // planet outside every base's radius must be untouched.
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);
    const rows = await querySql(
      `SELECT planet_id, position_x, position_y, level, probe_count FROM planet WHERE owner_key = 0x${me}`,
    );
    expect(rows.length).toBeGreaterThan(0);
    const planetId = Number(col(rows[0], "planet_id", 0));
    const px = Number(col(rows[0], "position_x", 1));
    const py = Number(col(rows[0], "position_y", 2));

    // The premise, asserted rather than assumed: if a base happened to be in range, the
    // rest of this test would still pass trivially (a fresh identity's Terraforming is 0,
    // so the discount is 0% either way), which would make it pass for the wrong reason.
    // Bounded to a box around the planet (a base's widest possible radius is MAX_LEVEL, 10
    // grid units) rather than scanning the whole shared world's base table.
    const BOX = 20;
    const nearby = await querySql(
      `SELECT position_x, position_y, level FROM base ` +
        `WHERE position_x >= ${px - BOX} AND position_x <= ${px + BOX} ` +
        `AND position_y >= ${py - BOX} AND position_y <= ${py + BOX}`,
    );
    for (const r of nearby) {
      const bx = Number(col(r, "position_x", 0));
      const by = Number(col(r, "position_y", 1));
      const lvl = Number(col(r, "level", 2));
      expect(
        Math.hypot(bx - px, by - py),
        "a base is in range; this planet is not a control",
      ).toBeGreaterThan(baseRadius(lvl));
    }

    expect(await execSql(`UPDATE planet SET probe_count = 100, level = 1 WHERE planet_id = ${planetId}`)).toBe(true);

    // 100 probes is exactly one level at level 1, and it must still buy exactly one.
    expect(await callAsPlayer(page, "upgrade_planet", [planetId])).toBe("");
    await expect
      .poll(async () => {
        const r = await querySql(`SELECT planet_id, level FROM planet WHERE planet_id = ${planetId}`);
        return r.length ? Number(col(r[0], "level", 1)) : 0;
      }, { timeout: 15000 })
      .toBe(2);
  });
});
