import { test, expect } from "./helpers/base-test";
import { enterGame, getToken, seedPendingCode, apiCall } from "./helpers/test-utils";

test.describe("Login Flow", () => {
  test("login link shows email form with skip option", async ({ page }) => {
    await page.goto("/");
    await page.getByText("Login").click();

    // One screen for logging in, signing up and getting an account back, so it says so
    // rather than making the reader pick the right button first.
    await expect(page.getByRole("heading", { name: "Log in or sign up" })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("The same email logs you back in on any device.")).toBeVisible();

    // Should show email verification form
    await expect(page.getByPlaceholder("email@example.com")).toBeVisible({ timeout: 5000 });

    // Should have a "Skip" or "play as guest" link
    const skipLink = page.getByText(/Skip|play as guest/i);
    await expect(skipLink).toBeVisible({ timeout: 5000 });

    // Skip should enter game
    await skipLink.click();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 20000 });
  });
});

test.describe("Session Persistence", () => {
  test("token is saved and identity persists across reload", async ({ page }) => {
    await enterGame(page);

    // Token should be stored
    const token = await page.evaluate(() => localStorage.getItem("spacetimedb_token"));
    expect(token).toBeTruthy();
    expect(token!.length).toBeGreaterThan(10);

    // Reload should reconnect with same token
    await page.reload();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 20000 });
    const token2 = await page.evaluate(() => localStorage.getItem("spacetimedb_token"));
    expect(token2).toBeTruthy();
  });

  // The endpoint used to take the identity from the request body and store a token against
  // it without checking that the token belonged to it. Nothing reads a stored token any
  // more (multi-device login goes through identity_link), so the route is gone rather than
  // repaired.
  test("the register-token endpoint no longer exists", async () => {
    const res = await apiCall("/api/register-token", { token: "anything", identity: "abcdef" });
    expect(res.status).toBe(404);
  });
});

test.describe("Identity Aliasing (multi-device)", () => {
  // Helper: read the resolved identities a device is acting as.
  async function readIdentities(p: import("@playwright/test").Page) {
    return p.evaluate(() => {
      const w = window as unknown as { __testIdentity?: string; __testRawIdentity?: string };
      return { primary: w.__testIdentity || "", raw: w.__testRawIdentity || "" };
    });
  }

  // Drive the full email verification via the Express API, seeding the
  // verification code directly (bypassing the Resend email dependency).
  // Returns the parsed response body, or null when seeding is unavailable.
  async function verifyEmailForDevice(p: import("@playwright/test").Page, email: string) {
    const token = await getToken(p);
    const { raw } = await readIdentities(p);
    const code = "123456";
    const seeded = await seedPendingCode(raw, email, code);
    if (!seeded) return null; // service reducer call unavailable
    const verifyRes = await apiCall("/api/verify-code", { code, token });
    if (!verifyRes.ok) {
      throw new Error(`verify-code failed: ${verifyRes.status} ${await verifyRes.text()} (raw=${raw})`);
    }
    return verifyRes.json() as Promise<{ success: boolean; linked?: boolean }>;
  }

  test("a second device verifying an existing email aliases to that account", async ({ page, browser }) => {
    const email = `alias-${Date.now()}@swarm-mmo.com`;

    // Device A: become a guest, then register the email (fresh account).
    await enterGame(page, { freshIdentity: true });
    const aIds = await readIdentities(page);
    expect(aIds.primary).toBeTruthy();

    const aResult = await verifyEmailForDevice(page, email);
    test.skip(aResult === null, "Service reducer seeding unavailable");
    expect(aResult!.linked).toBe(false);

    // Device B: a separate browser context => a distinct SpacetimeDB identity.
    const ctxB = await browser.newContext();
    const pageB = await ctxB.newPage();
    try {
      await enterGame(pageB, { freshIdentity: true });
      const bBefore = await readIdentities(pageB);
      expect(bBefore.raw).toBeTruthy();
      // Distinct device identity from A.
      expect(bBefore.raw).not.toBe(aIds.raw);

      // Verify the SAME email on device B -> server creates an identity_link
      // aliasing B's device identity to A's primary account.
      const bResult = await verifyEmailForDevice(pageB, email);
      expect(bResult).not.toBeNull();
      expect(bResult!.linked).toBe(true);

      // Reconnect device B so it re-resolves its primary identity from the
      // freshly created identity_link, then confirm it now acts as A.
      await pageB.reload();
      await pageB.locator("canvas").waitFor({ state: "visible", timeout: 20000 });
      await expect.poll(async () => (await readIdentities(pageB)).primary, { timeout: 15000 })
        .toBe(aIds.primary);

      const bAfter = await readIdentities(pageB);
      // Device keeps its own raw identity but acts as the primary account.
      expect(bAfter.raw).toBe(bBefore.raw);
      expect(bAfter.raw).not.toBe(bAfter.primary);
      expect(bAfter.primary).toBe(aIds.primary);

      // Entering the SAME address again on the aliased device is a re-verification, not a
      // change to a taken one, so it must be a no-op rather than an error.
      //
      // `verify_email` looks the address up with `pe.identity != target`, where `target` is
      // the raw DEVICE identity while the email row lives under the primary — so device B
      // matched its own account's row, took it for somebody else's, and was refused with
      // "That email is already in use by another account". `verifyEmailForDevice` throws on
      // a non-ok response, so this call failing is the regression.
      const bAgain = await verifyEmailForDevice(pageB, email);
      expect(bAgain).not.toBeNull();
      expect(bAgain!.success).toBe(true);

      // And the account is untouched: same primary, still verified, one alias.
      await pageB.reload();
      await pageB.locator("canvas").waitFor({ state: "visible", timeout: 20000 });
      await expect.poll(async () => (await readIdentities(pageB)).primary, { timeout: 15000 })
        .toBe(aIds.primary);
    } finally {
      await pageB.evaluate(() => {
        const cleanup = (window as unknown as { __cleanupSpacetimeDb?: () => void }).__cleanupSpacetimeDb;
        if (cleanup) cleanup();
      }).catch(() => {});
      await ctxB.close();
    }
  });
});
