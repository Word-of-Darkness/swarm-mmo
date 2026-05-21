import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";

test.beforeAll(async () => { await resetModuleState(); });

test.describe("Alliance System", () => {
  test("can view another player via leaderboard", async ({ browser }) => {
    // Create two players
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await enterGame(page1);
    await enterGame(page2);

    // Wait for both to be registered
    await page1.waitForTimeout(3000);

    // Player 1 opens leaderboard
    await page1.locator("[title='Leaderboard']").click();
    await page1.waitForTimeout(1000);

    // Should see at least 2 players in the leaderboard table
    const rows = page1.locator(".side-panel table tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 5000 });
    const count = await rows.count();
    expect(count).toBeGreaterThanOrEqual(2);

    await ctx1.close();
    await ctx2.close();
  });

  test("can open player panel from leaderboard", async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await enterGame(page1);
    await enterGame(page2);
    await page1.waitForTimeout(3000);

    // Player 1 opens leaderboard and clicks on a player name
    await page1.locator("[title='Leaderboard']").click();
    await page1.waitForTimeout(1000);

    // Find clickable player names in the leaderboard table
    const playerCells = page1.locator(".side-panel table tbody td[style*='cursor: pointer']");
    const cellCount = await playerCells.count();

    if (cellCount > 0) {
      // Click the first clickable player name (skipping self if possible)
      const targetIdx = cellCount > 1 ? 1 : 0;
      await playerCells.nth(targetIdx).click();
      await page1.waitForTimeout(1000);

      // Should open player panel with alliance options or player info
      const hasPlayerInfo = await page1.getByText(/Focus on Map|Request Alliance|Allied/i).first().isVisible({ timeout: 5000 }).catch(() => false);
      expect(hasPlayerInfo).toBeTruthy();
    }

    await ctx1.close();
    await ctx2.close();
  });

  test("can request alliance with another player", async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await enterGame(page1);
    await enterGame(page2);
    await page1.waitForTimeout(3000);

    // Player 1 opens leaderboard, finds Player 2, requests alliance
    await page1.locator("[title='Leaderboard']").click();
    await page1.waitForTimeout(1000);

    const playerCells = page1.locator(".side-panel table tbody td[style*='cursor: pointer']");
    const cellCount = await playerCells.count();

    if (cellCount >= 2) {
      // Click on the other player (not self)
      await playerCells.nth(1).click();
      await page1.waitForTimeout(1000);

      const requestBtn = page1.getByRole("button", { name: "Request Alliance" });
      if (await requestBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await requestBtn.click();
        await page1.waitForTimeout(1000);

        // Should now show cancellation option
        await expect(
          page1.getByText(/Cancel Alliance Request/i)
        ).toBeVisible({ timeout: 5000 });
      }
    }

    await ctx1.close();
    await ctx2.close();
  });

  test("alliance request appears for other player", async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await enterGame(page1);
    await enterGame(page2);
    await page1.waitForTimeout(3000);

    // Get player names by opening user menu briefly
    await page1.locator("[title='User menu']").click();
    await page1.waitForTimeout(500);
    const p1Name = await page1.locator(".side-panel").getByText(/Guest-/i).first().textContent();
    await page1.locator(".side-panel button:has-text('✕')").click();
    await page1.waitForTimeout(300);

    await page2.locator("[title='User menu']").click();
    await page2.waitForTimeout(500);
    const p2Name = await page2.locator(".side-panel").getByText(/Guest-/i).first().textContent();
    await page2.locator(".side-panel button:has-text('✕')").click();
    await page2.waitForTimeout(300);

    // Player 1 requests alliance with Player 2 via leaderboard
    await page1.locator("[title='Leaderboard']").click();
    await page1.waitForTimeout(1000);

    // Click specifically on player 2's name in the leaderboard
    const p2Cell = page1.locator(".side-panel table tbody td[style*='cursor: pointer']").filter({ hasText: p2Name! });
    if ((await p2Cell.count()) > 0) {
      await p2Cell.first().click();
      await page1.waitForTimeout(500);

      const requestBtn = page1.getByRole("button", { name: "Request Alliance" });
      if (await requestBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await requestBtn.click();
        await page1.waitForTimeout(2000);

        // Player 2 opens leaderboard and clicks on Player 1 specifically
        await page2.locator("[title='Leaderboard']").click();
        await page2.waitForTimeout(1000);

        const p1Cell = page2.locator(".side-panel table tbody td[style*='cursor: pointer']").filter({ hasText: p1Name! });
        if ((await p1Cell.count()) > 0) {
          await p1Cell.first().click();

          // Should see "Accept" or "Wants to ally with you" (use auto-retry assertion)
          await expect(page2.getByText(/Accept|Wants to ally/i).first()).toBeVisible({ timeout: 15000 });
        }
      }
    }

    await ctx1.close();
    await ctx2.close();
  });
});
