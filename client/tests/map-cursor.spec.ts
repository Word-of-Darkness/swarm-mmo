import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, querySql } from "./helpers/test-utils";
import { identityOf } from "./helpers/db";

/**
 * The keyboard cursor on the map: a blind player moves from body to body with the arrow
 * keys and hears each one, with direction and distance, through the polite live region.
 * No mouse anywhere below, except in the test that checks a mouse player keeps panning.
 */

const polite = (page: Page) => page.getByTestId("announcer-polite");
const map = (page: Page) => page.getByRole("application");

async function enterMapByKeyboard(page: Page) {
  await page.locator("body").press("m");
  await expect(map(page)).toBeFocused();
  await expect(polite(page)).toContainText("Map.");
}

test.describe("Map cursor", () => {
  test("M puts the keyboard on the map, and R and L describe the surroundings", async ({ page }) => {
    await enterGame(page);
    await enterMapByKeyboard(page);

    await page.keyboard.press("Home");
    await expect(polite(page)).toContainText("your planet");

    await page.keyboard.press("r");
    await expect(polite(page)).toContainText(/Within \d+ cells/);

    await page.keyboard.press("l");
    await expect(polite(page)).toContainText(/Galaxy \d+|centre of galaxy/);
  });

  test("arrow keys step to a neighbour and read its direction and distance", async ({ page }) => {
    await enterGame(page);
    await enterMapByKeyboard(page);
    await page.keyboard.press("Home");

    // Whatever lies round the home planet, some direction has a neighbour once the area has
    // loaded; each empty direction says so and moves the view.
    const step = /^(north|south|east|west|north-east|north-west|south-east|south-west), \d+ cells?: /;
    await expect(async () => {
      for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
        await page.keyboard.press(key);
        if (step.test((await polite(page).textContent()) ?? "")) return;
      }
      throw new Error("no neighbour in any direction yet");
    }).toPass({ timeout: 15000 });
  });

  test("S marks the home planet, Enter on a neutral target opens the send dial, and it sends", async ({ page }) => {
    await enterGame(page);
    const id = await identityOf(page);
    const swarmsBefore = (await querySql(`SELECT swarm_id FROM swarm WHERE owner_id = x'${id}'`)).length;
    await enterMapByKeyboard(page);

    await page.keyboard.press("Home");
    await expect(polite(page)).toContainText("your planet");
    await page.keyboard.press("s");
    await expect(polite(page)).toContainText("Sending from your planet");

    // Walk until the cursor is on a neutral planet the mark can reach.
    await expect(async () => {
      for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
        await page.keyboard.press(key);
        const said = (await polite(page).textContent()) ?? "";
        if (/neutral planet/.test(said) && /A send takes/.test(said)) return;
      }
      throw new Error("no reachable neutral planet yet");
    }).toPass({ timeout: 20000 });

    await page.keyboard.press("Enter");
    const slider = page.getByRole("slider");
    await expect(slider).toBeFocused();
    await page.keyboard.press("End");
    await page.getByTestId("dial-send").focus();
    await page.keyboard.press("Enter");

    await expect
      .poll(async () => (await querySql(`SELECT swarm_id FROM swarm WHERE owner_id = x'${id}'`)).length, { timeout: 10000 })
      .toBeGreaterThan(swarmsBefore);
  });

  test("Enter on your own body opens its menu, and Escape brings the keyboard back to the map", async ({ page }) => {
    await enterGame(page);
    await enterMapByKeyboard(page);
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(map(page)).toBeFocused();
  });

  test("a mouse click does not put the map in cursor mode", async ({ page }) => {
    await enterGame(page);
    const box = (await map(page).boundingBox())!;
    await page.mouse.click(box.x + 40, box.y + box.height - 40);
    await expect(map(page)).not.toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(polite(page)).not.toContainText(/cells?: /);
  });
});
