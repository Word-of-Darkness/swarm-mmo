import { test, expect } from "./helpers/base-test";

test.describe("Landing Screen", () => {
  test("displays the SWARM title and play button", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toContainText("SWARM");
    await expect(page.getByRole("button", { name: "PLAY" })).toBeVisible();
  });

  test("displays login link", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Login")).toBeVisible();
  });

  test("play button connects as guest and enters game", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "PLAY" }).click();

    // Should transition to game canvas
    await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 });
  });
});
