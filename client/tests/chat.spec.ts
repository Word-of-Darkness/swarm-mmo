import { test, expect } from "./helpers/base-test";
import { enterGame, querySql } from "./helpers/test-utils";

test.describe("Chat", () => {
  test("unread dot appears without the chat panel ever being opened", async ({ browser }) => {
    // The backlog is only subscribed while the panel is open, so the dot has to come from
    // the `chat_head` row instead. A reader who never opens chat holds no messages at all,
    // and this is the regression that would make their dot silently stop appearing.
    const readerCtx = await browser.newContext();
    const reader = await readerCtx.newPage();
    await enterGame(reader);
    await expect(reader.getByTestId("chat-unread")).toHaveCount(0);

    const senderCtx = await browser.newContext();
    const sender = await senderCtx.newPage();
    await enterGame(sender);
    await sender.locator("[title='Chat']").click();
    const input = sender.getByPlaceholder(/message/i);
    await expect(input).toBeVisible({ timeout: 5000 });
    await input.fill("ping from a stranger");
    await input.press("Enter");
    await expect(sender.getByText("ping from a stranger")).toBeVisible({ timeout: 10000 });

    await expect(reader.getByTestId("chat-unread")).toHaveCount(1, { timeout: 10000 });

    // The head row is the whole mechanism, so assert it directly too: a reader seeing the
    // dot while this table were empty would mean the dot came from somewhere else.
    const head = await querySql("SELECT latest_message_id FROM chat_head");
    expect(head.length).toBe(1);

    await senderCtx.close();
    await readerCtx.close();
  });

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
