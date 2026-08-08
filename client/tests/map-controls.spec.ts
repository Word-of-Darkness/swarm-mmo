import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

// Map-control feedback: Escape backing out of menus and the selection, and the
// confirmation line a group action leaves behind. The rest of the pointer feedback
// (the group-launch preview, the drop-target ring, the drag readout) is drawn straight
// onto the canvas and cannot be asserted from the DOM; the rules that decide what gets
// drawn are covered by src/targeting.test.ts.

/** Centre the camera on the player's home body and open its radial menu. */
async function openHomeMenu(page: import("@playwright/test").Page) {
  await page.locator("[title='Focus player']").click();
  await page.waitForTimeout(500);
  const box = (await page.locator("canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test.describe("Map controls", () => {
  test("Escape closes the radial menu, then clears the selection", async ({ page }) => {
    await enterGame(page);
    await openHomeMenu(page);

    // The menu is open on the home planet. Escape takes the menu, not the selection.
    const selectButton = page.locator('button:has-text("Select")');
    await expect(selectButton).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(selectButton).toHaveCount(0);

    // Select the planet, then Escape again with nothing open clears the selection.
    await openHomeMenu(page);
    await page.locator('button:has-text("Select")').click();
    await expect(page.getByText("1 planet selected")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByText("1 planet selected")).toHaveCount(0);
  });

  test("a group action says what it did", async ({ page }) => {
    await enterGame(page);
    await openHomeMenu(page);
    await page.locator('button:has-text("Select")').click();
    await expect(page.getByText("1 planet selected")).toBeVisible();

    await page.locator('button:has-text("Auto-upgrade")').click();
    await expect(page.getByText("Auto-upgrade set on 1 planet.")).toBeVisible();

    // And again to turn it off, with the toast following the state.
    await page.locator('button:has-text("Auto-upgrade")').click();
    await expect(page.getByText("Auto-upgrade cleared on 1 planet.")).toBeVisible();
  });
});
