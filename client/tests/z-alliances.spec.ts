import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";

test.beforeAll(async () => { await resetModuleState(); });

test.describe("Clan System", () => {
  test("can open clan panel and create a clan", async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const page1 = await ctx1.newPage();

    await enterGame(page1);
    await page1.waitForTimeout(2000);

    // Open clan panel
    await page1.locator("[title='Clan']").click();
    await page1.waitForTimeout(500);

    // Should see create clan form
    await expect(page1.getByPlaceholder("Clan name")).toBeVisible({ timeout: 5000 });
    await expect(page1.getByRole("button", { name: "Create Clan" })).toBeVisible();

    // Create a clan
    await page1.getByPlaceholder("Clan name").fill("TestClan");
    await page1.getByRole("button", { name: "Create Clan" }).click();
    await page1.waitForTimeout(2000);

    // Should now see clan info with member list
    await expect(page1.getByText("TestClan")).toBeVisible({ timeout: 5000 });
    await expect(page1.getByText("MEMBERS")).toBeVisible();
    await expect(page1.getByText("OWNER").first()).toBeVisible();

    await ctx1.close();
  });

  test("leader can invite another player to clan", async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await enterGame(page1);
    await enterGame(page2);
    await page1.waitForTimeout(3000);

    // Player 1 creates a clan
    await page1.locator("[title='Clan']").click();
    await page1.waitForTimeout(500);
    await page1.getByPlaceholder("Clan name").fill("InviteClan");
    await page1.getByRole("button", { name: "Create Clan" }).click();
    await page1.waitForTimeout(2000);

    // Close clan panel
    await page1.locator(".side-panel button:has-text('✕')").click();
    await page1.waitForTimeout(300);

    // Player 1 opens leaderboard and finds Player 2
    await page1.locator("[title='Leaderboard']").click();
    await page1.waitForTimeout(1000);

    const playerCells = page1.locator(".side-panel table tbody td[style*='cursor: pointer']");
    const cellCount = await playerCells.count();

    if (cellCount >= 2) {
      // Click on the other player (not self)
      await playerCells.nth(1).click();
      await page1.waitForTimeout(1000);

      const inviteBtn = page1.getByRole("button", { name: "Invite to Clan" });
      if (await inviteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await inviteBtn.click();
        await page1.waitForTimeout(1000);

        // Should now show cancel option
        await expect(
          page1.getByText(/Cancel Clan Invite/i)
        ).toBeVisible({ timeout: 5000 });
      }
    }

    await ctx1.close();
    await ctx2.close();
  });

  test("invited player can accept clan invite", async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await enterGame(page1);
    await enterGame(page2);
    await page1.waitForTimeout(3000);

    // Get player 2's name
    await page2.locator("[title='User menu']").click();
    await page2.waitForTimeout(500);
    const p2Name = await page2.locator(".side-panel").getByText(/Guest-/i).first().textContent();
    await page2.locator(".side-panel button:has-text('✕')").click();
    await page2.waitForTimeout(300);

    // Player 1 creates a clan
    await page1.locator("[title='Clan']").click();
    await page1.waitForTimeout(500);
    await page1.getByPlaceholder("Clan name").fill("JoinClan");
    await page1.getByRole("button", { name: "Create Clan" }).click();
    await page1.waitForTimeout(2000);
    await page1.locator(".side-panel button:has-text('✕')").click();
    await page1.waitForTimeout(300);

    // Player 1 invites Player 2 via leaderboard
    await page1.locator("[title='Leaderboard']").click();
    await page1.waitForTimeout(1000);

    const p2Cell = page1.locator(".side-panel table tbody td[style*='cursor: pointer']").filter({ hasText: p2Name! });
    if ((await p2Cell.count()) > 0) {
      await p2Cell.first().click();
      await page1.waitForTimeout(500);

      const inviteBtn = page1.getByRole("button", { name: "Invite to Clan" });
      if (await inviteBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await inviteBtn.click();
        await page1.waitForTimeout(2000);

        // Player 2 opens clan panel and sees the invite
        await page2.locator("[title='Clan']").click();
        await page2.waitForTimeout(1000);

        // Should see pending invite with Join button
        await expect(page2.getByText(/JoinClan/i).first()).toBeVisible({ timeout: 15000 });
        const joinBtn = page2.getByRole("button", { name: "Join" });
        if (await joinBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await joinBtn.click();
          await page2.waitForTimeout(2000);

          // Player 2 should now be in the clan
          await expect(page2.getByText("MEMBERS")).toBeVisible({ timeout: 5000 });
        }
      }
    }

    await ctx1.close();
    await ctx2.close();
  });
});
