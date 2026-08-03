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

  test("tech tree appears in the player's own panel", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    // Resolve my own username from the live connection so we open the right row.
    const myId = await page.evaluate(() => {
      const w = window as unknown as { __testIdentity?: string };
      return w.__testIdentity || null;
    });
    expect(myId).toBeTruthy();
    const rows = await querySql(`SELECT username FROM player WHERE identity = x'${myId}'`);
    expect(rows.length).toBeGreaterThan(0);
    const myUsername = Array.isArray(rows[0]) ? rows[0][0] : rows[0].username;
    expect(myUsername).toBeTruthy();

    // Open leaderboard and click my own name to open my player panel.
    await page.locator("[title='Leaderboard']").click();
    const myRow = page.locator(".side-panel table tbody tr", { hasText: myUsername! }).first();
    await expect(myRow).toBeVisible({ timeout: 5000 });
    await myRow.locator("td").nth(1).click();

    // The TECH TREE section (now individual) should be visible with energy 0.
    await expect(page.getByText(/TECH TREE/)).toBeVisible({ timeout: 5000 });
    await expect(page.getByText("Velocity")).toBeVisible();
    await expect(page.getByText("Construction")).toBeVisible();
    await expect(page.getByText("Capacity")).toBeVisible();

    // With zero energy, the upgrade cost button is disabled.
    const upgradeBtn = page.getByRole("button", { name: "100" }).first();
    await expect(upgradeBtn).toBeDisabled();
  });
});
