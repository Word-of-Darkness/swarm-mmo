import { test, expect, type Page } from "./helpers/base-test";
import {
  mockSendCode,
  querySql,
  readIdentities,
  resetModuleState,
  suppressTips,
  verifyEmailViaUi,
} from "./helpers/test-utils";
import { col, execSql, querySqlAsOwner } from "./helpers/db";

/**
 * When a device does not get a guest, and what it is told.
 *
 * The fingerprint caps guest creation at one per device and grants nothing else. Two
 * situations leave a device with no guest to create and none to resume:
 *
 *  - the browser blocks the check, so there is no fingerprint to cap on. This used to be
 *    waved through as "no cap", which made a privacy browser one fresh guest per storage
 *    clear — the cheapest account farm available.
 *  - the fingerprint already belongs to somebody's live account. This used to alias the
 *    device onto that account. A visitorId is a fuzzy hash of device characteristics, so
 *    that match happens between two phones of the same model, and the second one was handed
 *    the first one's empire; through verify_email's SIGN UP branch it could then write its
 *    own address onto that account.
 *
 * Both now refuse and send the player to the email form, which is the one thing that does
 * prove who they are. `guest_entry` in the module holds the rule; the cases below are the
 * player-visible half.
 */

test.beforeAll(async () => { await resetModuleState(); });

/** A fingerprint of this device, stable across reloads within one context. */
async function withFingerprint(page: Page, fp?: string): Promise<string> {
  const value = fp ?? "test" + Array.from({ length: 28 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  await page.addInitScript((v) => {
    (window as unknown as { __testFingerprint?: string }).__testFingerprint = v;
  }, value);
  // This spec enters the game itself rather than through enterGame, so it has to keep the
  // load-time tip out of the way on its own.
  await suppressTips(page);
  return value;
}

/** A browser whose fingerprinting is blocked, the way a privacy browser leaves it. */
async function withoutFingerprint(page: Page) {
  await withFingerprint(page, "");
}

async function pressPlay(page: Page) {
  await page.getByTestId("play").click();
}

async function playerRows(identity: string) {
  return querySql(
    `SELECT identity, username, verified, eliminated FROM player WHERE identity = x'${identity}'`,
  );
}

test.describe("A device that gets no guest", () => {
  test("a blocked fingerprint is sent to the email form, and no account is created", async ({ page }) => {
    await withoutFingerprint(page);
    await page.goto("/");
    await pressPlay(page);

    await expect(page.getByTestId("guest-blocked")).toBeVisible({ timeout: 25000 });
    await expect(page.getByPlaceholder("email@example.com")).toBeVisible();
    // Guest play is exactly what just failed, so the way back to it is gone.
    await expect(page.getByText("Play as guest instead")).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(0);

    const { raw } = await readIdentities(page);
    expect(raw, "the client never connected").toBeTruthy();
    expect((await playerRows(raw)).length, "a guest was created anyway").toBe(0);
  });

  test("the reason survives a reload", async ({ page }) => {
    // Without this the refresh reads as the app deciding on its own to demand an email.
    await withoutFingerprint(page);
    await page.goto("/play");
    await expect(page.getByTestId("guest-blocked")).toBeVisible({ timeout: 25000 });

    await page.reload();
    await expect(page.getByTestId("guest-blocked")).toBeVisible({ timeout: 25000 });
    await expect(page.getByPlaceholder("email@example.com")).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);
  });

  test("registering afterwards enters the game as a verified account", async ({ page }) => {
    await withoutFingerprint(page);
    await page.goto("/play");
    await expect(page.getByTestId("guest-blocked")).toBeVisible({ timeout: 25000 });
    await mockSendCode(page);

    await verifyEmailViaUi(page, `blocked-${Date.now()}@swarm-mmo.com`);

    await page.locator("canvas").waitFor({ state: "visible", timeout: 25000 });
    const { primary } = await readIdentities(page);
    await expect.poll(async () => {
      const rows = await playerRows(primary);
      return rows.length === 1 && col(rows[0], "verified", 2) === true;
    }, { timeout: 15000 }).toBe(true);
  });

  test("an eliminated player still respawns with fingerprinting blocked", async ({ page }) => {
    // The gate must only ever stand in front of account *creation*. A player who was
    // knocked out is missing from the `player` subscription (it filters eliminated rows),
    // so the client has to recognise them by their private row or it would refuse them
    // their own respawn.
    const fp = await withFingerprint(page);
    await page.goto("/");
    await pressPlay(page);
    await page.locator("canvas").waitFor({ state: "visible", timeout: 25000 });
    const { primary } = await readIdentities(page);
    // Written directly: Restart respawns in place now, so nothing a player does leaves them
    // eliminated. The gate reads the flag, not how it got set.
    await execSql(`UPDATE player SET eliminated = true WHERE identity = x'${primary}'`);
    await expect.poll(async () => col((await playerRows(primary))[0], "eliminated", 3), { timeout: 15000 })
      .toBe(true);

    // Same device, same identity, but the fingerprint has stopped computing (a browser
    // update is enough to do this to a real player).
    await withFingerprint(page, "");
    await page.goto("/");
    await pressPlay(page);

    await page.locator("canvas").waitFor({ state: "visible", timeout: 25000 });
    expect((await readIdentities(page)).primary).toBe(primary);
    expect(col((await playerRows(primary))[0], "eliminated", 3)).toBe(false);
    expect(fp, "the fingerprint should not have been needed").toBeTruthy();
  });
});

test.describe("A fingerprint that belongs to somebody else", () => {
  test("the colliding device is refused, not linked to the account", async ({ page, browser }) => {
    const fp = await withFingerprint(page);
    await page.goto("/");
    await pressPlay(page);
    await page.locator("canvas").waitFor({ state: "visible", timeout: 25000 });
    const { primary: owner } = await readIdentities(page);

    const ctx = await browser.newContext();
    const other = await ctx.newPage();
    try {
      // A second device that computes the same visitorId: no storage of its own, so it
      // looks like a first-time visitor whose fingerprint is already spoken for.
      await withFingerprint(other, fp);
      await other.goto("/");
      await other.getByTestId("play").click();

      await expect(other.getByTestId("guest-blocked")).toBeVisible({ timeout: 25000 });
      await expect(other.locator("canvas")).toHaveCount(0);

      const ids = await readIdentities(other);
      expect(ids.raw).not.toBe(owner);
      expect(ids.raw, "the device must still act as itself").toBe(ids.primary);
      expect(
        await querySqlAsOwner(`SELECT identity FROM identity_link WHERE identity = x'${ids.raw}'`),
        "the device was aliased onto the account it collided with",
      ).toHaveLength(0);
      expect((await playerRows(ids.raw)).length, "a second guest was created").toBe(0);

      // And registering from there builds its own account rather than claiming the one the
      // fingerprint pointed at. This is the escalation the aliasing opened up: verify_email
      // resolves through the device's link, so a linked device would have written its
      // address straight onto the other account.
      await mockSendCode(other);
      await verifyEmailViaUi(other, `collide-${Date.now()}@swarm-mmo.com`);
      await other.locator("canvas").waitFor({ state: "visible", timeout: 25000 });

      const after = await readIdentities(other);
      expect(after.primary, "the stranger's account was taken over").not.toBe(owner);
      expect(
        await querySqlAsOwner(`SELECT identity FROM identity_link WHERE primary_identity = x'${owner}'`),
        "a device ended up aliased onto the account it collided with",
      ).toHaveLength(0);
      // `verified` is the readable half of "the address landed on this account": the
      // SIGN UP branch sets it on whichever primary it resolved to. player_email itself is
      // private, so an unauthenticated read of it would pass no matter what.
      const ownerRows = await playerRows(owner);
      expect(ownerRows.length).toBe(1);
      expect(col(ownerRows[0], "verified", 2), "the other account was marked verified").toBe(false);
    } finally {
      await other.evaluate(() => {
        const cleanup = (window as unknown as { __cleanupSpacetimeDb?: () => void }).__cleanupSpacetimeDb;
        if (cleanup) cleanup();
      }).catch(() => {});
      await ctx.close();
    }
  });
});
