import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";

test.beforeAll(async () => { await resetModuleState(); });

test.describe("Clan Chat", () => {
  test("chat panel has Global and Clan tabs", async ({ page }) => {
    await enterGame(page);

    await page.locator("[title='Chat']").click();
    const panel = page.locator(".side-panel");
    await expect(panel.getByRole("button", { name: "Global" })).toBeVisible({ timeout: 5000 });
    await expect(panel.getByRole("button", { name: "Clan" })).toBeVisible({ timeout: 5000 });
  });

  test("clan tab is disabled when not in a clan", async ({ page }) => {
    await enterGame(page);

    await page.locator("[title='Chat']").click();
    const panel = page.locator(".side-panel");
    await panel.getByRole("button", { name: "Clan" }).click();

    // Should still be on global tab since player is not in a clan
    // The input should still have the global placeholder
    await expect(page.getByPlaceholder("Type a message...")).toBeVisible({ timeout: 5000 });
  });

  test("can send clan chat message after creating a clan", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await enterGame(page);
    await page.waitForTimeout(2000);

    // Create a clan first
    await page.locator("[title='Clan']").click();
    await page.waitForTimeout(500);
    await page.getByPlaceholder("Clan name").fill("ChatClan");
    await page.getByRole("button", { name: "Create Clan" }).click();
    await page.waitForTimeout(2000);

    // Close clan panel
    await page.locator(".side-panel button:has-text('\u2715')").click();
    await page.waitForTimeout(300);

    // Open chat panel
    await page.locator("[title='Chat']").click();
    await page.waitForTimeout(500);

    // Switch to clan tab
    const panel = page.locator(".side-panel");
    await panel.getByRole("button", { name: "Clan" }).click();
    await page.waitForTimeout(300);

    // Should see clan chat input
    const input = page.getByPlaceholder("Message your clan...");
    await expect(input).toBeVisible({ timeout: 5000 });

    // Send a clan message
    await input.fill("hello clan");
    await input.press("Enter");

    // The message should appear
    await expect(page.getByText("hello clan")).toBeVisible({ timeout: 10000 });

    await ctx.close();
  });

  test("clan chat messages are not visible in global chat", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await enterGame(page);
    await page.waitForTimeout(2000);

    // Create a clan
    await page.locator("[title='Clan']").click();
    await page.waitForTimeout(500);
    await page.getByPlaceholder("Clan name").fill("SecretClan");
    await page.getByRole("button", { name: "Create Clan" }).click();
    await page.waitForTimeout(2000);

    // Close clan panel
    await page.locator(".side-panel button:has-text('\u2715')").click();
    await page.waitForTimeout(300);

    // Open chat and send clan message
    await page.locator("[title='Chat']").click();
    await page.waitForTimeout(500);
    const panel = page.locator(".side-panel");
    await panel.getByRole("button", { name: "Clan" }).click();
    await page.waitForTimeout(300);

    const clanInput = page.getByPlaceholder("Message your clan...");
    await clanInput.fill("secret clan msg");
    await clanInput.press("Enter");
    await expect(page.getByText("secret clan msg")).toBeVisible({ timeout: 10000 });

    // Switch to global tab
    await panel.getByRole("button", { name: "Global" }).click();
    await page.waitForTimeout(500);

    // The clan message should NOT be visible in global chat
    await expect(page.getByText("secret clan msg")).not.toBeVisible();

    await ctx.close();
  });
});
