import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

// Map-control feedback: Escape backing out of menus and the selection, the confirmation
// line a group action leaves behind, and box-select mode. The pointer feedback drawn
// straight onto the canvas (the group-launch preview, the drop-target ring, the drag
// readout) cannot be asserted from the DOM; the rules that decide what gets drawn are
// covered by src/targeting.test.ts.
//
// The toolbar buttons are round IconButtons whose visible text is a curved rim label, so
// every locator here goes through the title attribute — "Auto" would also match "NoAuto".
const AUTO_UPGRADE = "[title='Enable auto-upgrade on selected planets']";
const BOX = "[title^='Box select']";

/** Centre the camera on the player's home body and open its radial menu. */
async function openHomeMenu(page: import("@playwright/test").Page) {
  await page.locator("[title='Focus player']").click();
  await page.waitForTimeout(500);
  const box = (await page.locator("canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test.describe("Map controls", () => {
  test("the radial menu captions the upgrade cost below the ring", async ({ page }) => {
    await enterGame(page);
    await openHomeMenu(page);

    // The rim label fits one word, so the probe cost lives in the caption chip that
    // RadialCaption renders clear of the ring. A level-1 planet costs 100 probes.
    await expect(page.getByText(/\/ 100 probes$/)).toBeVisible();
  });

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

    await page.locator(AUTO_UPGRADE).click();
    await expect(page.getByText("Auto-upgrade set on 1 planet.")).toBeVisible();
    // The button now reports itself as on, and its title flips to the off action.
    await expect(page.locator("[title='Disable auto-upgrade on selected planets']"))
      .toHaveAttribute("aria-pressed", "true");

    await page.locator("[title='Disable auto-upgrade on selected planets']").click();
    await expect(page.getByText("Auto-upgrade cleared on 1 planet.")).toBeVisible();
  });

  test("box select mode picks up planets from a drag over empty space", async ({ page }) => {
    await enterGame(page);
    await page.locator("[title='Focus player']").click();
    await page.waitForTimeout(500);

    const boxButton = page.locator(BOX);
    await expect(boxButton).toHaveAttribute("aria-pressed", "false");
    await boxButton.click();
    await expect(boxButton).toHaveAttribute("aria-pressed", "true");

    // Drag a rectangle across the viewport. The camera is centred on the home planet, so
    // a box around the centre catches it — a fresh guest owns exactly one planet.
    const canvas = (await page.locator("canvas").boundingBox())!;
    const cx = canvas.x + canvas.width / 2;
    const cy = canvas.y + canvas.height / 2;
    await page.mouse.move(cx - 250, cy - 200);
    await page.mouse.down();
    await page.mouse.move(cx + 250, cy + 200, { steps: 10 });
    await page.mouse.up();
    await expect(page.getByText("1 planet selected")).toBeVisible();

    // Escape clears the selection first, then leaves the mode.
    await page.keyboard.press("Escape");
    await expect(page.getByText("1 planet selected")).toHaveCount(0);
    await expect(boxButton).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(boxButton).toHaveAttribute("aria-pressed", "false");
  });

  test("the zoom buttons move the camera on a mouse too", async ({ page }) => {
    await enterGame(page);
    // Settle past the entry screen's auto-focus retries (App.tsx re-centres and resets
    // zoom to 1 every 100ms until the home body is found), or an early click here races
    // one of those resets and only some of the clicks below end up counting.
    await page.locator("[title='Focus player']").click();
    await page.waitForTimeout(600);

    // Same black-box proof as the touch spec: the default-map button only renders once
    // the camera crosses the zoomed-out grid threshold.
    const defaultMapButton = page.locator('[title="Default map"]');
    await expect(defaultMapButton).toHaveCount(0);
    const zoomOut = page.locator("[title^='Zoom out']");
    for (let i = 0; i < 10; i++) await zoomOut.click();
    await expect(defaultMapButton).toBeVisible();

    const zoomIn = page.locator("[title^='Zoom in']");
    for (let i = 0; i < 10; i++) await zoomIn.click();
    await expect(defaultMapButton).toHaveCount(0);
  });
});
