import { test, expect } from "@playwright/test";
import { enterGame, getServiceToken, callAsPlayer } from "./helpers/test-utils";
import { querySqlAsOwner } from "./helpers/db";

/**
 * The browser check, tested at the layer an abuser actually uses: raw reducer calls over
 * HTTP, not the UI.
 *
 * `z-` prefixed like `z-reducer-auth.spec.ts` because it flips a global switch on the
 * module. Every other spec runs with enforcement off (Express pushes `enforce: false`
 * whenever TURNSTILE_SECRET_KEY is unset, which is how the whole suite is configured), so
 * this file turns it on, asserts the gate, and turns it off again.
 *
 * ORDER MATTERS IN EVERY TEST: spawning is itself gated, so `enterGame` has to happen while
 * enforcement is off and the switch goes on afterwards. `beforeEach` guarantees that
 * regardless of what the previous test left behind, which also keeps these independent.
 *
 * Cloudflare is never contacted. Enforcement and attestation are both service-only
 * reducers, so the spec drives them directly with the owner token — the same approach
 * `seedPendingCode` and `spawnMeteorite` already use.
 */

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";

async function callService(reducer: string, args: unknown[]): Promise<string> {
  const res = await fetch(
    `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/call/${reducer}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${getServiceToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    },
  );
  return res.ok ? "" : await res.text();
}

const setEnforcement = (enforce: boolean) => callService("set_attestation_enforcement", [enforce]);
const attestIdentity = (identityHex: string, ttlMs: number) =>
  callService("record_attestation", [identityHex, ttlMs]);

const identityOfPage = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as { __testIdentity?: string }).__testIdentity ?? "");

/** A reducer that is gated, cheap, and needs no board state. */
const GATED = "upgrade_player_tech";

test.describe("Browser check", () => {
  test.describe.configure({ mode: "serial" });

  // Spawning is gated, so entry has to be possible before each test decides what to prove.
  test.beforeEach(async () => {
    expect(await setEnforcement(false)).toBe("");
  });

  test.afterAll(async () => {
    // Restore the suite-wide default whatever happened above, or every later spec spawns
    // into a world that refuses it.
    expect(await setEnforcement(false)).toBe("");
  });

  test("is inert until it is switched on", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    // The call may still be refused on its merits (energy); only the reason matters here.
    expect(await callAsPlayer(page, GATED, [0])).not.toContain("human_check_required");
  });

  test("refuses a value-creating action once enforced", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    expect(await setEnforcement(true)).toBe("");

    expect(await callAsPlayer(page, GATED, [0])).toContain("human_check_required");
  });

  test("leaves de-escalation and read markers open", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    expect(await setEnforcement(true)).toBe("");

    // Switching automation OFF must never need a check: a lapsed pass would otherwise leave
    // a player unable to stop their own empire. Same for marking logs read and leaving a
    // clan — none of them creates value, and all of them are ways out.
    expect(await callAsPlayer(page, "clear_attack_automation", [1])).not.toContain(
      "human_check_required",
    );
    expect(await callAsPlayer(page, "mark_logs_seen", [])).not.toContain("human_check_required");
    expect(await callAsPlayer(page, "leave_clan", [])).not.toContain("human_check_required");
  });

  test("admits the same action once the account is attested", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const identity = await identityOfPage(page);
    expect(identity).not.toBe("");

    expect(await setEnforcement(true)).toBe("");
    expect(await callAsPlayer(page, GATED, [0])).toContain("human_check_required");

    expect(await attestIdentity(identity, 10 * 60 * 1000)).toBe("");
    const rows = await querySqlAsOwner(`SELECT * FROM human_attestation2 WHERE identity = x'${identity}'`);
    expect(rows.length).toBe(1);

    expect(await callAsPlayer(page, GATED, [0])).not.toContain("human_check_required");
  });

  test("refuses to mint a brand-new account, and says so in words", async ({ page }) => {
    // The highest-value case in the feature: creating accounts in bulk is what a bot does,
    // and the one thing Turnstile genuinely prices. Also the case that cannot use
    // `enterGame`, because entering is exactly what must not work.
    expect(await setEnforcement(true)).toBe("");

    const fp =
      "test" + Array.from({ length: 28 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    await page.addInitScript((value) => {
      (window as unknown as { __testFingerprint?: string }).__testFingerprint = value;
    }, fp);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.goto("/");
    await page.getByTestId("play").click();

    // The refusal has to arrive as prose. `guestError` is rendered verbatim, so a missing
    // translation would put the literal "human_check_required" on the landing screen. This
    // asserts against that directly rather than trusting the mapping by inspection.
    const status = page.getByTestId("connect-status");
    await expect(status).toBeVisible({ timeout: 20000 });
    await expect(status).toContainText(/browser check/i, { timeout: 20000 });
    await expect(status).not.toContainText("human_check_required");
    await expect(page.locator("canvas")).toHaveCount(0);
  });

  test("the attest endpoint refuses to attest anyone while unconfigured", async ({ request }) => {
    // The suite runs without TURNSTILE_SECRET_KEY. Config reports that as a plain 200 with
    // `enabled: false`, deliberately not an error status: this is fetched on every connect,
    // and a 503 would log a console error on every page load — which is exactly what broke
    // panel-hardening.spec.ts, whose whole job is to notice console errors.
    const cfg = await request.get("/api/attest/config");
    expect(cfg.status()).toBe(200);
    expect(await cfg.json()).toEqual({ enabled: false });

    // Attesting, though, IS an error while unconfigured. A 200 here would mean the gate can
    // be opened by an unauthenticated POST with no token verification behind it.
    const post = await request.post("/api/attest", {
      data: { identity: "ab".repeat(32), token: "anything" },
    });
    expect(post.status()).toBe(503);
  });
});
