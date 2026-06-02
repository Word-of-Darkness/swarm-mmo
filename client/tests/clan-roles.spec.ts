import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";

test.beforeAll(async () => { await resetModuleState(); });

test.describe("Clan Roles", () => {
  test("clan creator is shown as OWNER", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await enterGame(page);
    await page.waitForTimeout(2000);

    await page.locator("[title='Clan']").click();
    await page.waitForTimeout(500);
    await page.getByPlaceholder("Clan name").fill("OwnerClan");
    await page.getByRole("button", { name: "Create Clan" }).click();
    await page.waitForTimeout(2000);

    // Creator is the owner
    await expect(page.getByText("OWNER").first()).toBeVisible({ timeout: 5000 });

    await ctx.close();
  });

  test("owner can promote a member to leader and grant invite rights", async ({ browser }) => {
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
    const p2Name = await page2
      .locator(".side-panel")
      .getByText(/Guest-/i)
      .first()
      .textContent();
    await page2.locator(".side-panel button:has-text('✕')").click();
    await page2.waitForTimeout(300);

    // Player 1 creates a clan
    await page1.locator("[title='Clan']").click();
    await page1.waitForTimeout(500);
    await page1.getByPlaceholder("Clan name").fill("RoleClan");
    await page1.getByRole("button", { name: "Create Clan" }).click();
    await page1.waitForTimeout(2000);
    await page1.locator(".side-panel button:has-text('✕')").click();
    await page1.waitForTimeout(300);

    // Player 1 invites Player 2 via leaderboard
    await page1.locator("[title='Leaderboard']").click();
    await page1.waitForTimeout(1000);
    const p2Cell = page1
      .locator(".side-panel table tbody td[style*='cursor: pointer']")
      .filter({ hasText: p2Name! });
    expect(await p2Cell.count()).toBeGreaterThan(0);
    await p2Cell.first().click();
    await page1.waitForTimeout(500);

    const inviteBtn = page1.getByRole("button", { name: "Invite to Clan" });
    await expect(inviteBtn).toBeVisible({ timeout: 5000 });
    await inviteBtn.click();
    await page1.waitForTimeout(2000);

    // Player 2 accepts the invite
    await page2.locator("[title='Clan']").click();
    await page2.waitForTimeout(1000);
    await expect(page2.getByText(/RoleClan/i).first()).toBeVisible({ timeout: 15000 });
    await page2.getByRole("button", { name: "Join" }).click();
    await page2.waitForTimeout(2000);

    // Player 2 is a plain member: no INVITE PLAYER controls
    await expect(page2.getByText("INVITE PLAYER")).not.toBeVisible();

    // Player 1 opens clan panel and promotes Player 2
    await page1.locator(".side-panel button:has-text('✕')").click();
    await page1.waitForTimeout(300);
    await page1.locator("[title='Clan']").click();
    await page1.waitForTimeout(1000);

    const promoteBtn = page1.getByRole("button", { name: "Promote" });
    await expect(promoteBtn).toBeVisible({ timeout: 5000 });
    await promoteBtn.click();
    await page1.waitForTimeout(1500);

    // Member row now shows the LEADER badge and a Demote button
    await expect(page1.getByText("LEADER").first()).toBeVisible({ timeout: 5000 });
    await expect(page1.getByRole("button", { name: "Demote" })).toBeVisible();

    // Player 2 now sees leader controls (INVITE PLAYER section)
    await page2.waitForTimeout(1500);
    await expect(page2.getByText("INVITE PLAYER")).toBeVisible({ timeout: 5000 });

    // Owner can demote back to member
    await page1.getByRole("button", { name: "Demote" }).click();
    await page1.waitForTimeout(1500);
    await expect(page2.getByText("INVITE PLAYER")).not.toBeVisible({ timeout: 5000 });

    await ctx1.close();
    await ctx2.close();
  });
});
