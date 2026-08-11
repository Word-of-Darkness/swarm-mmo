import { test, expect } from "./helpers/base-test";

/**
 * The in-app entry screen, which the SPA shows when it is opened without an intent to
 * play (in dev and test, Vite serves it at "/"; in production "/" is the crawlable
 * landing page and the SPA lives at /play).
 */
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

  test("the connecting splash is a spinner and the step it is on", async ({ page }) => {
    // Hold the socket open without forwarding anything: the handshake completes against the
    // mock, so no InitialConnection frame ever arrives and the client stays on the first
    // step. That is what makes the splash observable at all — with a real server it is gone
    // in well under a second.
    await page.routeWebSocket(/127\.0\.0\.1:3001/, () => {});
    await page.goto("/play");

    await expect(page.locator(".connect-spinner")).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("connect-status")).toHaveText("Connecting to the server…");
    // Nothing else: the wordmark and the Play button belong to the page that got them here.
    await expect(page.locator("h1")).toHaveCount(0);
    await expect(page.getByTestId("play")).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(0);
  });

  test("/play enters the game without a second button press", async ({ page }) => {
    // The landing page's PLAY link lands here. Somebody who has already pressed Play
    // once should not be shown the same button again.
    await page.goto("/play");
    await expect(page.locator("canvas")).toBeVisible({ timeout: 20000 });
  });
});
