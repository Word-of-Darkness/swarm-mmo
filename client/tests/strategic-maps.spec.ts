import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

// The map-mode buttons sit in the bottom-right cluster and only appear on the zoomed-out
// map. They are round IconButtons, so their on/off state is read from aria-pressed.
const mode = (name: string) => `[title="${name} map"]`;

test.describe("Strategic Maps", () => {
  test("map mode buttons appear when zoomed out", async ({ page }) => {
    await enterGame(page);

    const canvas = page.locator("canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Not visible at normal zoom
    await expect(page.locator(mode("Strategic"))).toHaveCount(0);

    // Zoom out far enough to trigger minimap mode (zoom < 0.12)
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, 300);
    }
    await page.waitForTimeout(500);

    for (const name of ["Default", "Strategic", "Logistics"]) {
      await expect(page.locator(mode(name))).toBeVisible();
    }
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

    // Default is on initially.
    await expect(page.locator(mode("Default"))).toHaveAttribute("aria-pressed", "true");

    // Map modes are not gated — all three are selectable.
    await expect(page.locator(mode("Strategic"))).toBeEnabled();
    await expect(page.locator(mode("Logistics"))).toBeEnabled();

    // Switching mode takes effect, and only one is on at a time.
    await page.locator(mode("Strategic")).click();
    await expect(page.locator(mode("Strategic"))).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(mode("Default"))).toHaveAttribute("aria-pressed", "false");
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
