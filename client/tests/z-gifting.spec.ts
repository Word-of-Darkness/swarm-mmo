import { test, expect, type Page } from "./helpers/base-test";
import {
  callAsPlayer,
  enterGame,
  enterGameVerified,
  focusPlayer,
  getServiceToken,
  querySql,
  resetModuleState,
} from "./helpers/test-utils";
import { col, hex, identityOf, querySqlAsOwner } from "./helpers/db";
import { grantBaseAt } from "./helpers/tech";

/**
 * Handing a planet, a sun, and a base to a clanmate, then the recipient picker itself.
 *
 * The point of this file is that a gift leaves the world in the same state a conquest
 * does, which is the whole design of `give_planet_as` / `give_sun_as` / `give_base_as`.
 * Three things carry that claim and nothing else can: the probes and level survive, the
 * automation does not, and both players' body counts move. `reducer-guards.spec.ts` covers
 * the refusals; here every call succeeds.
 *
 * `z-` prefixed and resetting, because it creates a clan and moves ownership of shared
 * world bodies — the same reason `z-clan-guards.spec.ts` gives.
 */

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";
const CLAN = "Almoners";
const GIFT_KIND_PLANET = 0;
const GIFT_KIND_SUN = 1;
const GIFT_KIND_BASE = 3;

/** Call a reducer as the database owner, for the service-only `grant_sun`. */
async function callAsOwner(reducer: string, args: unknown[]): Promise<string> {
  const res = await fetch(
    `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/call/${reducer}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${getServiceToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    },
  );
  return res.ok ? "" : await res.text();
}

async function ownerKeyOf(table: string, key: string, id: number): Promise<string> {
  const rows = await querySql(`SELECT owner_key FROM ${table} WHERE ${key} = ${id}`);
  expect(rows.length, `${table} ${id} is gone`).toBe(1);
  // `hex` and not a raw string: the SQL endpoint trims leading zeroes, so an identity
  // that happens to start with one comes back short.
  return hex(col(rows[0], "owner_key", 0));
}

// planet_count / sun_count live on player_score, not player: see write_planet_count in
// lib.rs. A missing row (nobody has captured or lost anything yet) reads as zero.
async function planetCountOf(identity: string): Promise<number> {
  const rows = await querySql(
    `SELECT planet_count FROM player_score WHERE identity = x'${identity}'`,
  );
  return rows.length ? Number(col(rows[0], "planet_count", 0)) : 0;
}

async function sunCountOf(identity: string): Promise<number> {
  const rows = await querySql(
    `SELECT sun_count FROM player_score WHERE identity = x'${identity}'`,
  );
  return rows.length ? Number(col(rows[0], "sun_count", 0)) : 0;
}

async function logCount(identity: string, logType: string): Promise<number> {
  const rows = await querySqlAsOwner(
    `SELECT log_id FROM game_log2 WHERE player_id = x'${identity}' AND log_type = '${logType}'`,
  );
  return rows.length;
}

// Gifting is disabled: `GIFTING_ENABLED` in client/src/gifting.ts and `GIFTING_ENABLED` in
// server/spacetimedb/src/command.rs are both `false`, so `give_bodies` rejects every call
// and no Give control renders. Re-enable this suite when those flip back.
test.describe.skip("Giving bodies to a clanmate", () => {
  let giver: Page;
  let receiver: Page;
  let giverId: string;
  let receiverId: string;

  test.beforeAll(async ({ browser }) => {
    await resetModuleState();

    // Two contexts with their own fingerprints. Without `freshIdentity` the server's
    // one-guest-per-device cap turns the second join into the first player again, and a
    // player cannot be their own clanmate.
    giver = await (await browser.newContext()).newPage();
    receiver = await (await browser.newContext()).newPage();
    // Founding and joining a clan require a verified account; see CLAUDE.md's
    // guest-account rules. `loner` below stays a guest: it never touches a clan.
    await enterGameVerified(giver);
    await enterGameVerified(receiver);
    giverId = await identityOf(giver);
    receiverId = await identityOf(receiver);
    expect(giverId).not.toBe(receiverId);

    expect(await callAsPlayer(giver, "create_clan", [CLAN])).toBe("");
    const clan = await querySql(`SELECT clan_id FROM clan2 WHERE name = '${CLAN}'`);
    const clanId = Number(col(clan[0], "clan_id", 0));
    expect(await callAsPlayer(giver, "invite_to_clan", [receiverId])).toBe("");
    const invites = await querySqlAsOwner(
      `SELECT invite_id FROM clan_invite2 WHERE clan_id = ${clanId}`,
    );
    expect(await callAsPlayer(receiver, "accept_clan_invite", [Number(col(invites[0], "invite_id", 0))])).toBe("");
    await expect
      .poll(async () =>
        (await querySql(`SELECT member_id FROM clan_member2 WHERE clan_id = ${clanId}`)).length,
      )
      .toBe(2);
  });

  test.afterAll(async () => {
    await giver?.context().close();
    await receiver?.context().close();
  });

  test("a given planet keeps its probes and level, loses its automation, and moves both counts", async () => {
    const mine = await querySql(
      `SELECT planet_id, probe_count, level FROM planet WHERE owner_key = x'${giverId}'`,
    );
    expect(mine.length, "the giver owns no planet").toBeGreaterThan(0);
    const planetId = Number(col(mine[0], "planet_id", 0));
    const level = Number(col(mine[0], "level", 2));

    // Set upgrade automation first, so its absence afterwards proves something. It is the
    // one piece of per-body state a transfer must NOT carry: it would be a standing order
    // to spend the recipient's probes.
    expect(await callAsPlayer(giver, "set_upgrade_automation", [planetId])).toBe("");
    await expect
      .poll(async () =>
        (await querySqlAsOwner(`SELECT planet_id FROM upgrade_automation WHERE planet_id = ${planetId}`)).length,
      )
      .toBe(1);

    const giverBefore = await planetCountOf(giverId);
    const receiverBefore = await planetCountOf(receiverId);

    expect(
      await callAsPlayer(giver, "give_bodies", [GIFT_KIND_PLANET, receiverId, [planetId]]),
    ).toBe("");

    await expect.poll(() => ownerKeyOf("planet", "planet_id", planetId)).toBe(receiverId);

    // Probes are materialized at the moment of the flip and then carry over, so the count
    // can only have grown by production between the read above and the call — never reset.
    const after = await querySql(
      `SELECT probe_count, level FROM planet WHERE planet_id = ${planetId}`,
    );
    expect(Number(col(after[0], "level", 1))).toBe(level);
    expect(Number(col(after[0], "probe_count", 0))).toBeGreaterThan(0);

    expect(
      (await querySqlAsOwner(`SELECT planet_id FROM upgrade_automation WHERE planet_id = ${planetId}`)).length,
    ).toBe(0);

    await expect.poll(() => planetCountOf(giverId)).toBe(giverBefore - 1);
    await expect.poll(() => planetCountOf(receiverId)).toBe(receiverBefore + 1);

    expect(await logCount(giverId, "gave")).toBe(1);
    expect(await logCount(receiverId, "received")).toBe(1);
  });

  test("giving two suns at once moves both counts, drops the relay, and logs once", async () => {
    // `grant_sun` rather than a real conquest: it exists so a test can put a sun in
    // somebody's hands without staging a ten-minute super-probe campaign, and it stages
    // the same `apply_sun_combat` a capture does.
    //
    // Two suns in one call, because the summary log is only observable above one body.
    // One row per body would blow past MAX_LOGS_PER_PLAYER on a full selection and fan
    // out as one push notification each, which is the regression this pins.
    const suns = await querySql("SELECT sun_id FROM sun2 LIMIT 3");
    expect(suns.length, "the world has fewer than three suns").toBeGreaterThanOrEqual(3);
    const [sunA, sunB, targetSunId] = suns.map((r) => Number(col(r, "sun_id", 0)));

    for (const id of [sunA, sunB]) {
      expect(await callAsOwner("grant_sun", [id, giverId, 5000])).toBe("");
      await expect.poll(() => ownerKeyOf("sun2", "sun_id", id)).toBe(giverId);
    }

    // A relay on one of them, for the same reason the planet test sets an upgrade
    // automation. The third sun is its target; the relay never has to fire, so the
    // threshold only has to be one the setter accepts. 5000 clears the floor at every
    // crossable border toll, and these three suns need not share a galaxy.
    expect(
      await callAsPlayer(giver, "set_sun_attack_automation", [sunA, targetSunId, 5000]),
    ).toBe("");
    await expect
      .poll(async () =>
        (await querySqlAsOwner(`SELECT source_sun_id FROM sun_attack_automation WHERE source_sun_id = ${sunA}`)).length,
      )
      .toBe(1);

    const giverBefore = await sunCountOf(giverId);
    const receiverBefore = await sunCountOf(receiverId);
    const gaveBefore = await logCount(giverId, "gave");
    const receivedBefore = await logCount(receiverId, "received");

    expect(
      await callAsPlayer(giver, "give_bodies", [GIFT_KIND_SUN, receiverId, [sunA, sunB]]),
    ).toBe("");

    await expect.poll(() => ownerKeyOf("sun2", "sun_id", sunA)).toBe(receiverId);
    await expect.poll(() => ownerKeyOf("sun2", "sun_id", sunB)).toBe(receiverId);
    await expect.poll(() => sunCountOf(giverId)).toBe(giverBefore - 2);
    await expect.poll(() => sunCountOf(receiverId)).toBe(receiverBefore + 2);
    expect(
      (await querySqlAsOwner(`SELECT source_sun_id FROM sun_attack_automation WHERE source_sun_id = ${sunA}`)).length,
    ).toBe(0);

    // Two bodies, one entry per side.
    expect(await logCount(giverId, "gave")).toBe(gaveBefore + 1);
    expect(await logCount(receiverId, "received")).toBe(receivedBefore + 1);
  });

  test("the Give button is on the ring for a clan member and absent for a clanless player", async ({ browser }) => {
    // The UI half. `enterGame` drops the camera on the player's own planet, so a click at
    // the centre of the canvas opens that planet's ring.
    const loner = await (await browser.newContext()).newPage();
    await enterGame(loner, { freshIdentity: true });

    const openOwnPlanetRing = async (page: Page) => {
      const box = (await page.locator("canvas").first().boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };

    await openOwnPlanetRing(receiver);
    await expect(receiver.getByTestId("radial-give")).toBeVisible({ timeout: 10000 });

    // Same gesture, no clan: the item is absent rather than disabled, so the ring does
    // not carry a permanently dead entry for every solo player.
    await openOwnPlanetRing(loner);
    await expect(loner.getByTestId("radial-give")).toHaveCount(0);

    await loner.context().close();
  });

  /**
   * The picker itself, which had no coverage at all: every gift above reaches `give_bodies`
   * through `callAsPlayer`, so nothing proved the dialog lists the right people, hands the
   * right recipient to the confirm step, or that cancelling anywhere along the way leaves
   * ownership alone.
   *
   * Runs before the base gift below, and deliberately so: `focusPlayer` centres the camera
   * on whichever of the receiver's bodies ranks highest, and a base's garrison dwarfs a
   * planet's probe count. Once the receiver holds one, `openOwnBodyRing` below would find
   * the base's ring instead of a planet's or sun's, and giving the base away would not move
   * the planet/sun count this test polls on. It takes the receiver's side, since by this
   * point the receiver owns the planet and suns handed over above.
   */
  test("the recipient picker lists only clanmates and hands the pick to the confirm step", async () => {
    /**
     * Centre on an owned body and open its ring, retrying the click.
     *
     * One click is not enough here the way it is in the test above: this runs after two
     * gifts have changed who owns what, so `focusPlayer` picks whichever body the cache
     * yields first and the viewport subscription may still be delivering it when the click
     * lands. A click on a body that has not arrived yet opens nothing.
     */
    const openOwnBodyRing = async (page: Page) => {
      const box = (await page.locator("canvas").first().boundingBox())!;
      for (let attempt = 0; attempt < 10; attempt++) {
        await focusPlayer(page);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        const give = page.getByTestId("radial-give");
        if (await give.isVisible({ timeout: 1500 }).catch(() => false)) return give;
        await page.keyboard.press("Escape");
      }
      throw new Error("could not open a ring with a Give button on an owned body");
    };

    await (await openOwnBodyRing(receiver)).click();

    const dialog = receiver.getByTestId("give-dialog");
    await expect(dialog, "the Give button opened no picker").toBeVisible({ timeout: 10000 });

    // One clanmate, and it is the giver — not the receiver themselves. A picker that listed
    // the current player would offer a gift that goes nowhere.
    const rows = receiver.getByTestId("give-recipient");
    await expect(rows).toHaveCount(1);
    const giverName = String(
      col(
        (await querySql(`SELECT username FROM player WHERE identity = x'${giverId}'`))[0],
        "username",
        0,
      ),
    );
    await expect(rows.first()).toContainText(giverName);

    // Picking a recipient closes the picker and opens the confirm step naming that person.
    await rows.first().click();
    await expect(dialog).toHaveCount(0);
    await expect(receiver.getByText(new RegExp(`to ${giverName}\\.`))).toBeVisible({ timeout: 10000 });

    /**
     * Planets AND suns. By this point in the serial block the receiver holds both, and
     * `focusPlayer` centres whichever the cache yields first, so the ring above may belong
     * to either. Counting only planets made the final assertion depend on which kind the
     * camera happened to land on — that is exactly how this test first went flaky.
     */
    const bodyCount = async () =>
      (await querySql(`SELECT planet_id FROM planet WHERE owner_key = x'${receiverId}'`)).length +
      (await querySql(`SELECT sun_id FROM sun2 WHERE owner_key = x'${receiverId}'`)).length;

    // Cancel first: the confirm step is the last point at which nothing has moved yet.
    const before = await bodyCount();
    expect(before, "the receiver owns no body to give").toBeGreaterThan(0);
    await receiver.getByRole("button", { name: "Cancel" }).click();
    await receiver.waitForTimeout(1500);
    expect(await bodyCount(), "cancelling the confirm still gave a body away").toBe(before);

    // Now go through with it, so the dialog's own path to the reducer is proven end to end.
    await (await openOwnBodyRing(receiver)).click();
    await receiver.getByTestId("give-recipient").first().click();
    await receiver.getByRole("button", { name: "Give", exact: true }).click();

    await expect.poll(bodyCount, { timeout: 15000 }).toBe(before - 1);
  });

  // Last in the block deliberately: its garrison dwarfs anything else the receiver holds,
  // and `focusPlayer` centres on whichever owned body ranks highest, so any test after this
  // one that opens a ring by centring the camera would land on this base instead of a
  // planet or sun.
  test("a given base keeps its garrison and level, moves ownership, and logs once", async () => {
    // Far from any galaxy: `raise_base` needs an empty cell, and `grantBaseAt` raises one
    // wherever it is pointed rather than seeking a spot, the same reason
    // `z-tech-base-radius.spec.ts` picks a fixed anchor.
    const base = await grantBaseAt(giver, giverId, 750000, 750000, 2);

    const before = await querySql(
      `SELECT superprobes, level FROM base WHERE base_id = ${base.baseId}`,
    );
    const superprobesBefore = Number(col(before[0], "superprobes", 0));
    const gaveBefore = await logCount(giverId, "gave");
    const receivedBefore = await logCount(receiverId, "received");

    expect(
      await callAsPlayer(giver, "give_bodies", [GIFT_KIND_BASE, receiverId, [base.baseId]]),
    ).toBe("");

    await expect.poll(() => ownerKeyOf("base", "base_id", base.baseId)).toBe(receiverId);

    // `give_base_as` settles the drain to the CURRENT owner before the flip (see its doc
    // comment in lib.rs), so a gift that lands inside the same production tick it was
    // granted in leaves the garrison exactly where it was; there is nothing else that
    // could spend it.
    const after = await querySql(
      `SELECT superprobes, level FROM base WHERE base_id = ${base.baseId}`,
    );
    expect(Number(col(after[0], "level", 1))).toBe(2);
    expect(Number(col(after[0], "superprobes", 0))).toBe(superprobesBefore);

    expect(await logCount(giverId, "gave")).toBe(gaveBefore + 1);
    expect(await logCount(receiverId, "received")).toBe(receivedBefore + 1);
  });
});
