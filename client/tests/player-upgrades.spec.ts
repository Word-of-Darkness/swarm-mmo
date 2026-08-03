import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
async function querySql(sql: string): Promise<any[]> {
  const url = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: sql,
  });
  if (!res.ok) return [];
  const data = await res.json();
  if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0].rows)) {
    return data[0].rows;
  }
  return [];
}

test.describe("Individual energy and tech upgrades", () => {
  test("player energy defaults to zero", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    // Energy lives on the owner-scoped `player_private` companion table.
    const players = await querySql(
      "SELECT player_private.energy FROM player_private JOIN player ON player_private.identity = player.identity WHERE player.eliminated = false"
    );
    expect(players.length).toBeGreaterThan(0);
    for (const row of players) {
      const energy = Array.isArray(row) ? row[0] : row.energy;
      expect(Number(energy)).toBe(0);
    }
  });

  test("player_upgrade table exists and is empty for a new player", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    // Query should not error; a fresh player has no upgrades yet.
    const upgrades = await querySql("SELECT upgrade_id FROM player_upgrade");
    expect(upgrades.length).toBe(0);

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("tech upgrades panel lists every upgrade and gates on energy", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    // Tech upgrades live in their own top-bar panel, keyed to the acting player.
    await page.locator("[title='Tech upgrades']").click();
    const panel = page.locator(".side-panel", { hasText: "Tech Upgrades" });

    // A fresh player has no energy, so the balance reads zero.
    await expect(panel.getByText("Energy: 0")).toBeVisible({ timeout: 5000 });

    // All five upgrade types are listed at level 0 (mirrors the server's
    // upgrade_type ids). Anchored on the "<Name> Lv <n>" row heading so the
    // match can't drift into the effect description below it.
    for (const name of ["Velocity", "Construction", "Defense", "Toughness", "Conversion"]) {
      await expect(panel.getByText(new RegExp(`^${name} Lv 0$`))).toBeVisible();
    }

    // With zero energy, the level-1 upgrade button (cost 100) is disabled.
    await expect(panel.getByRole("button", { name: "100" }).first()).toBeDisabled();
  });
});
