import { test, expect, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

test.describe("Chat", () => {
  test("can send a chat message", async ({ page }) => {
    await enterGame(page);

    // Open chat panel
    await page.locator("[title='Chat']").click();
    const input = page.getByPlaceholder(/message/i);
    await expect(input).toBeVisible({ timeout: 5000 });

    // Type and send a message
    await input.fill("hello from e2e test");
    await input.press("Enter");

    // The message should appear in the chat
    await expect(page.getByText("hello from e2e test")).toBeVisible({ timeout: 10000 });
  });

  test("chat messages persist across panel toggles", async ({ page }) => {
    await enterGame(page);

    await page.locator("[title='Chat']").click();
    const input = page.getByPlaceholder(/message/i);
    await input.fill("persistent msg");
    await input.press("Enter");
    await expect(page.getByText("persistent msg")).toBeVisible({ timeout: 10000 });

    // Close and reopen using dispatchEvent (side panel z-index covers top bar)
    await page.locator("[title='Chat']").dispatchEvent("click");
    await page.waitForTimeout(300);
    await page.locator("[title='Chat']").dispatchEvent("click");

    await expect(page.getByText("persistent msg")).toBeVisible({ timeout: 5000 });
  });
});
