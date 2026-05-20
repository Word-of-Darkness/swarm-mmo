import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Game Interactions", () => {
  test("player can interact with canvas (pan, zoom, keyboard)", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    const canvas = page.locator("canvas");
    await expect(canvas).toBeVisible();

    // Focus on player's planet if focus button exists
    const focusBtn = page.locator("[title='Focus player']");
    if (await focusBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await focusBtn.click();
      await page.waitForTimeout(500);
    }

    // Test drag/pan
    const box = await canvas.boundingBox();
    if (box) {
      const startX = box.x + 50;
      const startY = box.y + 50;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 100, startY + 100, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(300);
    }
    await expect(canvas).toBeVisible();

    // Test keyboard shortcuts (WASD + zoom)
    await canvas.click();
    for (const key of ["w", "a", "s", "d", "+", "-"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(50);
    }
    await expect(canvas).toBeVisible();

    // Test Ctrl+wheel (pinch zoom simulation)
    if (box) {
      const centerX = box.x + box.width / 2;
      const centerY = box.y + box.height / 2;
      await page.mouse.move(centerX, centerY);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -50);
      await page.keyboard.up("Control");
      await page.waitForTimeout(200);
    }
    await expect(canvas).toBeVisible();

    // Test clicking center of canvas (where planet might be)
    if (box) {
      await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
      await page.waitForTimeout(500);
    }
    await expect(canvas).toBeVisible();
  });
});
