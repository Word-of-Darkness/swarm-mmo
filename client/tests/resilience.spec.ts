import { test, expect, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

// The live connection db.ts exposes for tests. `stamped` marks the connection
// object that was live before the drop, so a reconnect (which builds a fresh
// DbConnection) is distinguishable from the old one simply still being there.
type ProbedConnection = { isActive?: boolean; __probe?: boolean; disconnect(): void };
function readConnection(page: Page) {
  return page.evaluate(() => {
    const c = (window as unknown as { __spacetimeDbConn?: ProbedConnection }).__spacetimeDbConn;
    const identity = (window as unknown as { __testIdentity?: string }).__testIdentity || "";
    return { active: !!c?.isActive, stamped: !!c?.__probe, identity };
  });
}

test.describe("Connection Resilience", () => {
  test("reconnects after the connection drops", async ({ page }) => {
    await enterGame(page);
    await expect.poll(async () => (await readConnection(page)).active, { timeout: 20000 }).toBe(true);
    const before = await readConnection(page);

    // Close the socket and mark the connection that owned it. Note that
    // context.setOffline() cannot be used here: Chromium leaves an already
    // established WebSocket open, so the client never sees a disconnect.
    await page.evaluate(() => {
      const c = (window as unknown as { __spacetimeDbConn?: ProbedConnection }).__spacetimeDbConn;
      if (!c) throw new Error("no live connection to drop");
      c.__probe = true;
      c.disconnect();
    });

    // db.ts waits 1s before the first retry and doubles the delay after every
    // failed attempt, so allow well over that for a replacement connection.
    await expect.poll(async () => {
      const c = await readConnection(page);
      return c.active && !c.stamped;
    }, { timeout: 30000 }).toBe(true);

    // The reconnect reuses the stored token, so the player keeps their account
    // instead of being spawned as a new guest, and stays in the game.
    expect((await readConnection(page)).identity).toBe(before.identity);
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
