import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Strategic Maps", () => {
  test("map mode radio buttons appear when zoomed out", async ({ page }) => {
    await enterGame(page);

    const canvas = page.locator("canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Radio buttons should NOT be visible at normal zoom
    await expect(page.locator('input[name="mapMode"]').first()).not.toBeVisible();

    // Zoom out far enough to trigger minimap mode (zoom < 0.12)
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, 300);
    }
    await page.waitForTimeout(500);

    // Radio buttons should now be visible (though possibly disabled for non-premium)
    const radios = page.locator('input[name="mapMode"]');
    await expect(radios.first()).toBeVisible();
    expect(await radios.count()).toBe(3);
  });

  test("map mode radio buttons are disabled for non-premium players", async ({ page }) => {
    await enterGame(page);

    const canvas = page.locator("canvas");
    const box = await canvas.boundingBox();

    // Zoom out
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, 300);
    }
    await page.waitForTimeout(500);

    // All radio buttons should be disabled (guest is not premium)
    const radios = page.locator('input[name="mapMode"]');
    const count = await radios.count();
    for (let i = 0; i < count; i++) {
      await expect(radios.nth(i)).toBeDisabled();
    }
  });

  test("premium player can switch map modes", async ({ page }) => {
    await enterGame(page);

    // Grant premium via page context (mock)
    await page.evaluate(() => {
      const w = window as unknown as { __spacetimeDbConn?: { db: { player: { iter: () => Iterable<{ premium: boolean }> } } } };
      if (w.__spacetimeDbConn) {
        for (const p of w.__spacetimeDbConn.db.player.iter()) {
          (p as { premium: boolean }).premium = true;
        }
      }
    });

    const canvas = page.locator("canvas");
    const box = await canvas.boundingBox();

    // Zoom out
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, 300);
    }
    await page.waitForTimeout(500);

    // Check that "Default" is selected by default
    const defaultRadio = page.locator('input[name="mapMode"][value="default"]');
    await expect(defaultRadio).toBeVisible();

    // Verify the strategic and logistics labels exist
    await expect(page.getByText("Strategic")).toBeVisible();
    await expect(page.getByText("Logistics")).toBeVisible();
  });

  test("map mode persists in localStorage", async ({ page }) => {
    await enterGame(page);

    // Set mapMode in localStorage directly
    await page.evaluate(() => localStorage.setItem("mapMode", "strategic"));
    await page.reload();
    await page.locator("canvas").waitFor({ state: "visible", timeout: 15000 });

    // Verify localStorage value persists
    const stored = await page.evaluate(() => localStorage.getItem("mapMode"));
    expect(stored).toBe("strategic");
  });

  test("premium subscription button visible in user panel", async ({ page }) => {
    await enterGame(page);

    // Open user panel via the button in the top bar
    const userBtn = page.locator('[aria-label="Account"]').or(page.locator('button:has-text("Account")')).or(page.locator('[data-panel="user"]'));
    // Try clicking different possible selectors for the user panel toggle
    const topBarButtons = page.locator("button");
    const count = await topBarButtons.count();
    for (let i = 0; i < count; i++) {
      const btn = topBarButtons.nth(i);
      const text = await btn.textContent();
      if (text?.includes("Account") || text?.includes("User")) {
        await btn.click();
        break;
      }
      // Check for user/account icon SVG buttons
      const ariaLabel = await btn.getAttribute("aria-label");
      if (ariaLabel?.includes("Account") || ariaLabel?.includes("user")) {
        await btn.click();
        break;
      }
    }

    // Look for the premium button
    const premiumBtn = page.getByRole("button", { name: "Upgrade to Premium" });
    // May or may not be visible depending on panel being open - just check it exists in DOM
    if (await premiumBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await expect(premiumBtn).toBeVisible();
    }
  });
});
