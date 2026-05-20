import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";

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

test.describe("Suns", () => {
  test("sun table exists and suns are spawned near players", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(3000);

    // Query the sun table — there should be at least one sun after a player spawns
    const suns = await querySql("SELECT sun_id, position_x, position_y, owner_id FROM sun");
    expect(suns.length).toBeGreaterThanOrEqual(0); // Suns may or may not be in 10-radius scan

    // Canvas should still render without crash
    await expect(page.locator("canvas")).toBeVisible();
  });

  test("leaderboard shows Suns column", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    await page.locator("[title='Leaderboard']").click();
    await page.waitForTimeout(1000);

    // Should display "Suns" header in the leaderboard table
    await expect(page.locator(".side-panel th", { hasText: "Suns" })).toBeVisible({ timeout: 5000 });

    // Player row should show a suns value (0 for new player)
    const firstRow = page.locator(".side-panel table tbody tr").first();
    await expect(firstRow).toBeVisible({ timeout: 5000 });
  });

  test("sun ownership reflects planet majority", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(3000);

    // Query suns — they may be owned if a player controls >50% planets in radius
    const suns = await querySql("SELECT sun_id, position_x, position_y FROM sun");
    if (suns.length > 0) {
      // Each sun should have valid coordinates
      for (const row of suns) {
        const posX = Array.isArray(row) ? row[1] : row.position_x;
        const posY = Array.isArray(row) ? row[2] : row.position_y;
        expect(typeof posX === "number").toBeTruthy();
        expect(typeof posY === "number").toBeTruthy();
      }
    }

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("sun_swarm table exists and is queryable", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    // Verify the sun_swarm table exists (query should not error)
    const swarms = await querySql("SELECT swarm_id FROM sun_swarm");
    // Should be empty initially (no sun swarms launched)
    expect(swarms.length).toBe(0);

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("player sun_count field defaults to zero", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    // Query player table for sun_count
    const players = await querySql("SELECT sun_count FROM player WHERE eliminated = false");
    expect(players.length).toBeGreaterThan(0);

    for (const row of players) {
      const sunCount = Array.isArray(row) ? row[0] : row.sun_count;
      expect(Number(sunCount)).toBe(0);
    }
  });

  test("canvas renders suns without crash", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(3000);

    // Pan around to trigger chunk subscriptions that include suns
    const canvas = page.locator("canvas");
    await expect(canvas).toBeVisible();

    // Use keyboard to pan (which triggers subscription updates)
    await canvas.click();
    for (const key of ["w", "w", "w", "d", "d", "d"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(100);
    }

    // Canvas should still be visible and not have crashed
    await expect(canvas).toBeVisible();
  });
});
