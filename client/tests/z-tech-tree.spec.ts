/**
 * The tech tree: which upgrades unlock which.
 *
 * The shape is pinned on both sides — `every_tech_reaches_a_root` and its neighbours in
 * server/spacetimedb/src/tests.rs, and techTree.parity.test.ts against the generated
 * fixture. What only shows up end to end is that the reducer enforces the tree at all, and
 * that it enforces it as an UNLOCK rather than a standing requirement: an account that
 * already holds levels in a gated tech has to keep buying them, which is the whole reason
 * this could ship over a live world.
 *
 * `z-` prefixed and resetting, because it spends a player's tech permanently.
 */
import { test, expect } from "./helpers/base-test";
import { callAsPlayer, enterGame, resetModuleState } from "./helpers/test-utils";
import { execSql, identityOf } from "./helpers/db";
import { TECH, grantEnergy, setTechLevel, techLevels } from "./helpers/tech";
import { TECH_GATE_LEVELS } from "../src/constants";

const [FIRST_GATE] = TECH_GATE_LEVELS;

test.describe.serial("The tech tree", () => {
  test.beforeAll(async () => {
    await resetModuleState();
  });

  test("refuses a gated upgrade and names what would open it", async ({ browser }) => {
    const page = await (await browser.newContext()).newPage();
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);
    await grantEnergy(page, me);

    // Salvage sits under Assault. With nothing bought, the refusal has to say so rather
    // than take the energy.
    const refused = await callAsPlayer(page, "upgrade_player_tech", [TECH.salvage]);
    expect(refused, "a gated upgrade was sold to a player with an empty tree").toContain(
      "Requires Assault"
    );
    expect(refused).toContain(String(FIRST_GATE));
    expect((await techLevels(me)).salvage, "the refused upgrade was bought anyway").toBe(0);

    // A branch root has no gate, so it is always available.
    expect(
      await callAsPlayer(page, "upgrade_player_tech", [TECH.assault]),
      "a branch root was gated"
    ).toBe("");
  });

  test("opens the gated upgrade once its parent is deep enough", async ({ browser }) => {
    const page = await (await browser.newContext()).newPage();
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);

    await setTechLevel(page, me, TECH.assault, FIRST_GATE);
    await grantEnergy(page, me);
    expect(
      await callAsPlayer(page, "upgrade_player_tech", [TECH.salvage]),
      "the gate did not open at the level it names"
    ).toBe("");
    expect((await techLevels(me)).salvage).toBe(1);

    // One under the gate is still short, on a second branch so the first is undisturbed.
    await setTechLevel(page, me, TECH.defense, FIRST_GATE - 1);
    await grantEnergy(page, me);
    expect(
      await callAsPlayer(page, "upgrade_player_tech", [TECH.toughness]),
      "the gate opened one level early"
    ).toContain("Requires Defense");
  });

  test("never blocks an upgrade the account already holds levels in", async ({ browser }) => {
    // The migration path, and the one failure that would be invisible until a live account
    // hit it: a prerequisite is an unlock condition, so a tech bought before the tree
    // existed has to keep going up even with its parent at zero.
    const page = await (await browser.newContext()).newPage();
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);

    // Stand in for a pre-tree account: a level in a gated tech with nothing above it.
    await setTechLevel(page, me, TECH.navigation, FIRST_GATE);
    await execSql(
      `UPDATE player_upgrade SET level = 0 WHERE player_id = x'${me}' AND upgrade_type = ${TECH.velocity}`
    );
    await grantEnergy(page, me);

    const before = (await techLevels(me)).navigation;
    expect(before, "the stand-in account holds no level to grandfather").toBeGreaterThan(0);
    expect(
      await callAsPlayer(page, "upgrade_player_tech", [TECH.navigation]),
      "an account was frozen out of a tech it had already bought"
    ).toBe("");
    expect((await techLevels(me)).navigation).toBe(before + 1);
  });
});
