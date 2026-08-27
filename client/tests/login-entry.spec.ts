import { test, expect, type Page } from "./helpers/base-test";
import {
  mockSendCode,
  querySql,
  readIdentities,
  resetModuleState,
  suppressTips,
  verifyEmailViaUi,
  waitForSpawnableWorld,
} from "./helpers/test-utils";
import { col } from "./helpers/db";

/**
 * What happens between an accepted code and the game.
 *
 * A player reported pressing Restart, being dropped on the entry screen, logging in with an
 * email code, watching the button say "Verifying" and then nothing. The verify itself had
 * succeeded; it was the spawn afterwards that stalled, most likely on the Turnstile solve,
 * and the login screen rendered none of the states that spawn can be in. These tests pin
 * the two halves of the fix: the wait is shown on the landing splash, and an existing
 * account never waits on the browser check at all.
 *
 * Cloudflare is never contacted. `/api/attest/config` is answered as "enabled" and the widget
 * is a fake that never calls back, which is the worst case a half-broken extension produces.
 */

const TTL_MS = 30 * 60 * 1000;

test.beforeAll(async () => { await resetModuleState(); });

/** `public/sw.js` re-issues requests, and those bypass `page.route`. See attestation-widget.spec.ts. */
test.use({ serviceWorkers: "block" });

/** A device fingerprint, so this context's guest is not refused by the one-per-device cap. */
async function withFingerprint(page: Page) {
  const fp = "test" + Array.from({ length: 28 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  await page.addInitScript((value) => {
    (window as unknown as { __testFingerprint?: string }).__testFingerprint = value;
  }, fp);
  await suppressTips(page);
}

/** The check switched on, with a widget that accepts every execute and answers none. */
async function installSilentTurnstile(page: Page) {
  await page.route(/\/api\/attest\/config$/, (route) =>
    route.fulfill({ json: { enabled: true, siteKey: "fake-site-key", ttlMs: TTL_MS } }),
  );
  await page.route(/\/api\/attest$/, (route) =>
    route.fulfill({ json: { ok: true, expiresAt: Date.now() + TTL_MS } }),
  );
  await page.addInitScript(() => {
    (window as unknown as { turnstile: unknown }).turnstile = {
      render: () => "w1",
      execute: () => {},
      reset: () => {},
      remove: () => {},
    };
  });
}

async function isEliminated(identity: string): Promise<boolean> {
  const rows = await querySql(`SELECT identity, eliminated FROM player WHERE identity = x'${identity}'`);
  expect(rows.length, "the player row is missing").toBe(1);
  return col(rows[0], "eliminated", 1) === true;
}

test.describe("Entering after a code is accepted", () => {
  test("the wait is shown on the entry screen, and a browser check that never answers does not stop a new account", async ({ page }) => {
    await withFingerprint(page);
    await installSilentTurnstile(page);
    await waitForSpawnableWorld();
    await page.goto("/play?login=1");
    await mockSendCode(page);
    await page.getByPlaceholder("email@example.com").waitFor({ state: "visible", timeout: 20000 });

    await verifyEmailViaUi(page, `silent-check-${Date.now()}@swarm-mmo.com`);

    // The form is gone and the splash is up, naming a step, before the game appears.
    // This is the half of the fix that turns "nothing happened" into something to read.
    const status = page.getByTestId("connect-status");
    await expect(status).toBeVisible({ timeout: 10000 });
    await expect(page.getByPlaceholder("000000")).toHaveCount(0);

    // A brand-new account does wait on the check, but only for ATTEST_ENTRY_TIMEOUT_MS;
    // then it spawns and lets the server decide. The suite runs without a Turnstile secret,
    // so the server does not enforce, and the game follows.
    await page.locator("canvas").waitFor({ state: "visible", timeout: 30000 });
  });

  test("restart, then log in with a code, reaches the game without waiting on the browser check", async ({ page }) => {
    await withFingerprint(page);
    await installSilentTurnstile(page);
    await waitForSpawnableWorld();
    await page.goto("/play?login=1");
    await mockSendCode(page);
    await page.getByPlaceholder("email@example.com").waitFor({ state: "visible", timeout: 20000 });

    // The account: registered before the first spawn, so it is verified from the start.
    const email = `restart-login-${Date.now()}@swarm-mmo.com`;
    await verifyEmailViaUi(page, email);
    await page.locator("canvas").waitFor({ state: "visible", timeout: 30000 });
    const { primary } = await readIdentities(page);

    // The reported sequence: Restart, land on the entry screen, choose Login, enter the
    // code for the same address.
    await page.locator("[title='User menu']").click();
    await page.getByRole("button", { name: "Restart" }).click();
    await page.getByLabel("I understand this cannot be undone.").check();
    await page.getByRole("button", { name: "Confirm Restart" }).click();
    await expect(page.getByTestId("play")).toBeVisible({ timeout: 15000 });
    await expect.poll(() => isEliminated(primary), { timeout: 10000 }).toBe(true);

    await page.getByText("Login", { exact: true }).click();
    await page.getByPlaceholder("email@example.com").waitFor({ state: "visible", timeout: 20000 });
    const started = Date.now();
    await verifyEmailViaUi(page, email);

    // An existing account is respawned without a solve, so this is a connect and a
    // reducer call, not the ATTEST_ENTRY_TIMEOUT_MS wait the new account above sat through.
    await page.locator("canvas").waitFor({ state: "visible", timeout: 30000 });
    expect(Date.now() - started, "an existing account waited on the browser check").toBeLessThan(9000);
    expect(await isEliminated(primary), "the restart did not respawn the account").toBe(false);
  });
});
