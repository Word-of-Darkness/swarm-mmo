import { test, expect, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Connection Resilience", () => {
  test("reconnects after brief network interruption", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    // Simulate going offline then back online
    await page.context().setOffline(true);
    await page.waitForTimeout(1000);
    await page.context().setOffline(false);

    // Should recover — canvas still visible
    await page.waitForTimeout(3000);
    await expect(page.locator("canvas")).toBeVisible();
  });

  test("no console errors on initial load", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await enterGame(page);
    await page.waitForTimeout(3000);

    // Filter out known non-critical errors if any
    const criticalErrors = errors.filter(
      (e) => !e.includes("ResizeObserver") && !e.includes("Non-Error")
    );
    expect(criticalErrors).toHaveLength(0);
  });
});

test.describe("Responsive Layout", () => {
  test("works on mobile viewport", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "PLAY" })).toBeVisible();

    await page.getByRole("button", { name: "PLAY" }).click();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 });
  });

  test("works on tablet viewport", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/");
    await page.getByRole("button", { name: "PLAY" }).click();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 });
  });
});
