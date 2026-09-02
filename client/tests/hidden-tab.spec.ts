import { test, expect, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

// A hidden tab draws nothing but keeps every subscription streaming, which is traffic paid
// for rows nobody is looking at. db.ts lets the socket go once the tab has been hidden long
// enough and picks it up again when the player comes back.
type ProbedConnection = { isActive?: boolean; disconnect(): void };
function readConnection(page: Page) {
  return page.evaluate(() => {
    const c = (window as unknown as { __spacetimeDbConn?: ProbedConnection }).__spacetimeDbConn;
    const identity = (window as unknown as { __testIdentity?: string }).__testIdentity || "";
    return { active: !!c?.isActive, identity };
  });
}

/** The tile subscription's live key set, published by `TiledSubscription.publishForTests`. */
const tileKeys = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __tileKeys?: string[] }).__tileKeys ?? []);

/**
 * Put the page into the visibility state a backgrounded tab is in. Playwright has no API for
 * this (a page it owns is always visible), so the properties db.ts reads are redefined and
 * the event it listens for is dispatched.
 */
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (h ? "hidden" : "visible"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test.describe("Hidden tab", () => {
  test("drops the connection while hidden and resumes it on return", async ({ page }) => {
    await enterGame(page);
    await expect.poll(async () => (await readConnection(page)).active, { timeout: 20000 }).toBe(true);
    const before = await readConnection(page);

    // Half a second instead of the five real minutes. The override is read when the timer is
    // armed, so setting it after the connection is up is early enough.
    await page.evaluate(() => {
      (window as unknown as { __hiddenDisconnectMs?: number }).__hiddenDisconnectMs = 500;
    });

    await setHidden(page, true);
    await expect.poll(async () => (await readConnection(page)).active, { timeout: 10000 }).toBe(false);

    // The part worth pinning: an ordinary dropped socket schedules a reconnect within a
    // second, so a pause that failed to retire its generation would come straight back and
    // the tab would go on streaming exactly as before.
    await page.waitForTimeout(4000);
    expect((await readConnection(page)).active).toBe(false);

    await setHidden(page, false);
    await expect.poll(async () => (await readConnection(page)).active, { timeout: 30000 }).toBe(true);

    // Resuming reuses the stored token, so the player comes back to their own account rather
    // than being spawned as a new guest, and never left the game screen.
    expect((await readConnection(page)).identity).toBe(before.identity);
    await expect(page.locator("canvas")).toBeVisible();
  });

  test("keeps the connection through a brief hide", async ({ page }) => {
    await enterGame(page);
    await expect.poll(async () => (await readConnection(page)).active, { timeout: 20000 }).toBe(true);
    const before = await readConnection(page);

    // Switching away to read something and coming back must not cost a fresh snapshot of the
    // world, which is why the pause waits rather than firing on the visibility change.
    await page.evaluate(() => {
      (window as unknown as { __hiddenDisconnectMs?: number }).__hiddenDisconnectMs = 60000;
    });

    await setHidden(page, true);
    await page.waitForTimeout(1500);
    await setHidden(page, false);

    const after = await readConnection(page);
    expect(after.active).toBe(true);
    expect(after.identity).toBe(before.identity);
  });

  test("releases the viewport while hidden and refills it on return", async ({ page }) => {
    await enterGame(page);
    await expect.poll(async () => (await readConnection(page)).active, { timeout: 20000 }).toBe(true);
    // The tiles are what the tab was streaming for nothing: swarms inserting and deleting
    // across the visible region, planets rewritten as they change hands.
    await expect.poll(async () => (await tileKeys(page)).length, { timeout: 20000 }).toBeGreaterThan(0);

    await page.evaluate(() => {
      const w = window as unknown as { __hiddenViewportReleaseMs?: number; __hiddenDisconnectMs?: number };
      w.__hiddenViewportReleaseMs = 500;
      // Long, so this test pins the viewport release on its own rather than the socket drop
      // that would empty the tiles as a side effect.
      w.__hiddenDisconnectMs = 120000;
    });

    await setHidden(page, true);
    await expect.poll(async () => (await tileKeys(page)).length, { timeout: 10000 }).toBe(0);
    // The half of it that makes this worth doing at all: the socket stays up, so coming back
    // costs a tile snapshot and not a fresh snapshot of every global subscription too.
    expect((await readConnection(page)).active).toBe(true);

    await setHidden(page, false);
    await expect.poll(async () => (await tileKeys(page)).length, { timeout: 20000 }).toBeGreaterThan(0);
    await expect(page.locator("canvas")).toBeVisible();
  });

  test("keeps the viewport through a glance at another tab", async ({ page }) => {
    await enterGame(page);
    await expect.poll(async () => (await tileKeys(page)).length, { timeout: 20000 }).toBeGreaterThan(0);
    const before = await tileKeys(page);

    // The release waits rather than firing on the visibility change, so a switch away and
    // straight back does not pay for a tile snapshot it did not need. Same reasoning as the
    // socket-level test above, one stage earlier.
    await page.evaluate(() => {
      (window as unknown as { __hiddenViewportReleaseMs?: number }).__hiddenViewportReleaseMs = 60000;
    });

    await setHidden(page, true);
    await page.waitForTimeout(1500);
    await setHidden(page, false);

    expect(await tileKeys(page)).toEqual(before);
  });
});
