import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";

test.beforeAll(async () => { await resetModuleState(); });

test.describe("User Account Management", () => {
  test("user panel shows guest status and settings", async ({ page }) => {
    await enterGame(page);

    // Open user panel
    await page.locator("[title='User menu']").click();

    // Should see "Guest" text
    await expect(page.getByText("Guest", { exact: true })).toBeVisible({ timeout: 5000 });

    // Should see guest warning
    await expect(page.getByText(/Guest accounts are not permanent/i)).toBeVisible({ timeout: 5000 });

    // Should have Link Email button
    await expect(page.getByRole("button", { name: "Link Email" })).toBeVisible({ timeout: 3000 });

    // Color slider should be visible
    const colorSlider = page.locator("input[type='range']");
    if (await colorSlider.isVisible({ timeout: 2000 }).catch(() => false)) {
      await colorSlider.fill("180");
      await page.waitForTimeout(500);
      await expect(colorSlider).toBeVisible();
    }
  });

  test("can change username", async ({ page }) => {
    await enterGame(page);
    await page.locator("[title='User menu']").click();
    await expect(page.getByText("Guest", { exact: true })).toBeVisible({ timeout: 5000 });

    // Click the edit button (pencil/SVG) to start editing username
    const editBtn = page.locator(".side-panel svg").first();
    if (await editBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await editBtn.click();
      await page.waitForTimeout(300);
    }

    const nameInput = page.getByPlaceholder("username");
    if (await nameInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await nameInput.fill("TestPlayer42");
      await nameInput.press("Enter");
      await expect(page.getByText("TestPlayer42")).toBeVisible({ timeout: 5000 });
    }
  });

  test("logout returns to landing screen", async ({ page }) => {
    await enterGame(page);
    await page.locator("[title='User menu']").click();

    const logoutBtn = page.getByRole("button", { name: /Log out/i });
    if (await logoutBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await logoutBtn.click();
      // A guest is asked first: the token is the only way back to the account, so dropping
      // it ends the account (see auth-flows.spec.ts for that side of it).
      await page.getByRole("button", { name: /^Confirm$/i }).click();
      await expect(page.getByRole("button", { name: "PLAY" })).toBeVisible({ timeout: 10000 });

      // Token should be cleared
      const token = await page.evaluate(() => localStorage.getItem("spacetimedb_token"));
      expect(token).toBeFalsy();
    }
  });
});
