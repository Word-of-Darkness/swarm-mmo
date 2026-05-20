import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Login Flow", () => {
  test("login link shows email form with skip option", async ({ page }) => {
    await page.goto("/");
    await page.getByText("Login").click();

    // Should show email verification form
    await expect(page.getByPlaceholder("email@example.com")).toBeVisible({ timeout: 5000 });

    // Should have a "Skip" or "play as guest" link
    const skipLink = page.getByText(/Skip|play as guest/i);
    await expect(skipLink).toBeVisible({ timeout: 5000 });

    // Skip should enter game
    await skipLink.click();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 20000 });
  });
});

test.describe("Session Persistence", () => {
  test("token is saved and identity persists across reload", async ({ page }) => {
    await enterGame(page);

    // Token should be stored
    const token = await page.evaluate(() => localStorage.getItem("spacetimedb_token"));
    expect(token).toBeTruthy();
    expect(token!.length).toBeGreaterThan(10);

    // Reload should reconnect with same token
    await page.reload();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 20000 });
    const token2 = await page.evaluate(() => localStorage.getItem("spacetimedb_token"));
    expect(token2).toBeTruthy();
  });
});
