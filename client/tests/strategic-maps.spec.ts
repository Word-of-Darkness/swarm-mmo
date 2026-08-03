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

    // Radio buttons should now be visible
    const radios = page.locator('input[name="mapMode"]');
    await expect(radios.first()).toBeVisible();
    expect(await radios.count()).toBe(3);
  });

  test("every map mode is selectable", async ({ page }) => {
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

    // Default is selected initially.
    const defaultRadio = page.locator('input[name="mapMode"][value="default"]');
    await expect(defaultRadio).toBeChecked();

    // Map modes are not gated — all three are selectable.
    const strategic = page.locator('input[name="mapMode"][value="strategic"]');
    const logistics = page.locator('input[name="mapMode"][value="logistics"]');
    await expect(strategic).toBeEnabled();
    await expect(logistics).toBeEnabled();

    // Switching mode takes effect.
    await strategic.check();
    await expect(strategic).toBeChecked();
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
});
