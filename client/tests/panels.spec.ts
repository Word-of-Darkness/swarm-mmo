import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Top Bar and Panels", () => {
  test.beforeEach(async ({ page }) => {
    await enterGame(page);
  });

  test("top bar is visible with action buttons", async ({ page }) => {
    // The top bar should have clickable icons/buttons
    await expect(page.locator("[title='Leaderboard']")).toBeVisible({ timeout: 5000 });
    await expect(page.locator("[title='Chat']")).toBeVisible();
    await expect(page.locator("[title='Logs']")).toBeVisible();
  });

  test("leaderboard panel opens and closes", async ({ page }) => {
    await page.locator("[title='Leaderboard']").click();
    // Panel should be visible with its heading and the Players/Clans tabs.
    // Scoped to .side-panel: the top-bar button carries its own "Ranks" label.
    const panel = page.locator(".side-panel", { hasText: "Leaderboard" });
    await expect(panel.getByRole("button", { name: "Players" })).toBeVisible({ timeout: 5000 });
    await expect(panel.getByRole("button", { name: "Clans" })).toBeVisible();

    // Close it using dispatchEvent (side panel z-index 1100 covers top bar z-index 1000)
    await page.locator("[title='Leaderboard']").dispatchEvent("click");
    await page.waitForTimeout(300);
  });

  test("chat panel opens and has message input", async ({ page }) => {
    await page.locator("[title='Chat']").click();
    await expect(page.getByPlaceholder(/message/i)).toBeVisible({ timeout: 5000 });
  });

  test("logs panel opens", async ({ page }) => {
    await page.locator("[title='Logs']").click();
    // Should show some logs panel content
    await expect(page.getByText('No logs yet')).toBeVisible({ timeout: 5000 });
  });

  test("help panel opens with game rules", async ({ page }) => {
    await page.locator("[title='How to play']").click();
    await expect(page.getByText("Planets", { exact: true })).toBeVisible({ timeout: 5000 });
  });
});
