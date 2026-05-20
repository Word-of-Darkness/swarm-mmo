import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Leaderboard", () => {
  test("leaderboard shows table with player rows", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    await page.locator("[title='Leaderboard']").click();
    await page.waitForTimeout(1000);

    // Should display table headers
    await expect(page.locator(".side-panel th").first()).toBeVisible({ timeout: 5000 });

    // At least one player row should be visible
    const rows = page.locator(".side-panel table tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 5000 });

    // Table should be rendered (pagination may not exist with few players)
    await expect(page.locator(".side-panel table")).toBeVisible();
  });
});

test.describe("Quest System", () => {
  test("game loads without crash when quest system is active", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(3000);

    // Quest panel may auto-show - verify content if visible
    const hasQuest = await page.getByText(/Conquer/i).isVisible({ timeout: 3000 }).catch(() => false);
    if (hasQuest) {
      await expect(page.getByText(/Conquer a Planet/i).first()).toBeVisible();
    }
    // Canvas should be stable regardless
    await expect(page.locator("canvas")).toBeVisible();
  });
});
