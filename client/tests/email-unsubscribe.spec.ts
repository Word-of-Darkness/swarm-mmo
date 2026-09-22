import crypto from "crypto";
import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, getToken, seedPendingCode, apiCall } from "./helpers/test-utils";
import { querySqlAsOwner } from "./helpers/db";

const EXPRESS = "http://127.0.0.1:8081";

// Mirrors the resolution in global-setup, which passes this through to the Express process.
const UNSUBSCRIBE_SECRET = process.env.UNSUBSCRIBE_SECRET || "test-unsubscribe-secret";

/** Mirrors `createUnsubscribeToken` in client/server.ts. */
function unsubscribeToken(email: string): string {
  const hmac = crypto.createHmac("sha256", UNSUBSCRIBE_SECRET);
  hmac.update(email);
  return Buffer.from(email).toString("base64url") + "." + hmac.digest("hex");
}

async function identityOf(page: Page): Promise<string> {
  const hex = await page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity || ""
  );
  expect(hex, "page never resolved an identity").toBeTruthy();
  return hex;
}

/** Reads `email_unsubscribed` off the account's player_private row. */
async function isUnsubscribed(identityHex: string): Promise<boolean> {
  const rows = await querySqlAsOwner(
    `SELECT email_unsubscribed FROM player_private WHERE identity = x'${identityHex}'`
  );
  expect(rows.length, "no player_private row for this account").toBeGreaterThan(0);
  const row = rows[0];
  return Boolean(Array.isArray(row) ? row[0] : row.email_unsubscribed);
}

/**
 * Register `email` against this device's account, seeding the verification code directly so
 * the test does not depend on Resend. Returns the account identity, or null when service
 * reducer seeding is unavailable.
 */
async function registerEmail(page: Page, email: string): Promise<string | null> {
  const token = await getToken(page);
  const raw = await page.evaluate(
    () => (window as unknown as { __testRawIdentity?: string }).__testRawIdentity || ""
  );
  const code = "123456";
  if (!(await seedPendingCode(raw, email, code))) return null;
  const res = await apiCall("/api/verify-code", { code, token });
  if (!res.ok) throw new Error(`verify-code failed: ${res.status} ${await res.text()}`);
  return identityOf(page);
}

test.describe("Email unsubscribe", () => {
  test("a GET renders a confirmation form and changes nothing", async ({ page }) => {
    const email = `unsub-get-${Date.now()}@swarm-mmo.com`;
    await enterGame(page, { freshIdentity: true });
    const identity = await registerEmail(page, email);
    test.skip(identity === null, "Service reducer seeding unavailable");
    expect(await isUnsubscribed(identity!)).toBe(false);

    const res = await fetch(`${EXPRESS}/api/unsubscribe?token=${unsubscribeToken(email)}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('method="post"');
    expect(html).toContain('action="/api/unsubscribe"');

    // The scanner-prefetch case: following the link must not have unsubscribed anyone.
    expect(await isUnsubscribed(identity!)).toBe(false);
  });

  test("a POST from the confirmation form unsubscribes", async ({ page }) => {
    const email = `unsub-post-${Date.now()}@swarm-mmo.com`;
    await enterGame(page, { freshIdentity: true });
    const identity = await registerEmail(page, email);
    test.skip(identity === null, "Service reducer seeding unavailable");

    const res = await fetch(`${EXPRESS}/api/unsubscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: unsubscribeToken(email) }).toString(),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Unsubscribed");
    expect(await isUnsubscribed(identity!)).toBe(true);
  });

  test("RFC 8058 one-click unsubscribes", async ({ page }) => {
    const email = `unsub-oneclick-${Date.now()}@swarm-mmo.com`;
    await enterGame(page, { freshIdentity: true });
    const identity = await registerEmail(page, email);
    test.skip(identity === null, "Service reducer seeding unavailable");

    // What Gmail and Outlook send when the List-Unsubscribe-Post header is present: the
    // token stays in the query string and the body is the fixed one-click marker.
    const res = await fetch(`${EXPRESS}/api/unsubscribe?token=${unsubscribeToken(email)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    expect(res.status).toBe(200);
    expect(await isUnsubscribed(identity!)).toBe(true);
  });

  test("a tampered token is refused on both methods", async () => {
    const email = "tampered@swarm-mmo.com";
    const forged = unsubscribeToken(email).replace(/.$/, (c) => (c === "0" ? "1" : "0"));

    const get = await fetch(`${EXPRESS}/api/unsubscribe?token=${forged}`);
    expect(get.status).toBe(400);

    const post = await fetch(`${EXPRESS}/api/unsubscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: forged }).toString(),
    });
    expect(post.status).toBe(400);
  });
});
