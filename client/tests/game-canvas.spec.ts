import { test, expect, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Game Canvas", () => {
  test("canvas renders and responds to input", async ({ page }) => {
    await enterGame(page);

    const canvas = page.locator("canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100);
    expect(box!.height).toBeGreaterThan(100);

    // Camera pans with keyboard
    await canvas.click();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(200);
    await expect(canvas).toBeVisible();

    // Zoom with mouse wheel
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(200);
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(200);
    await expect(canvas).toBeVisible();
  });
});
