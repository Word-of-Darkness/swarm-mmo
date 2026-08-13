import { test, expect } from "@playwright/test";
import { enterGame, getServiceToken, callAsPlayer, querySql } from "./helpers/test-utils";

/**
 * The browser check, tested at the layer an abuser actually uses: raw reducer calls over
 * HTTP, not the UI.
 *
 * `z-` prefixed like `z-reducer-auth.spec.ts` because it flips a global switch on the
 * module. Every other spec runs with enforcement off (Express pushes `enforce: false`
 * whenever TURNSTILE_SECRET_KEY is unset, which is how the whole suite is configured), so
 * this file turns it on, asserts the gate, and turns it off again in `afterAll`. Leaving it
 * on would break any spec that happened to run afterwards.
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

test.describe("Browser check", () => {
  test.describe.configure({ mode: "serial" });

  test.afterAll(async () => {
    // Restore the suite-wide default whatever happened above, or every later spec spawns
    // into a world that refuses it.
    expect(await setEnforcement(false)).toBe("");
  });

  test("is inert until it is switched on", async ({ page }) => {
    expect(await setEnforcement(false)).toBe("");
    await enterGame(page, { freshIdentity: true });
    // A launch at your own planet is refused on its merits, not by the gate, so the useful
    // assertion is only that the refusal is not the browser check.
    const err = await callAsPlayer(page, "upgrade_player_tech", [0]);
    expect(err).not.toContain("human_check_required");
  });

  test("refuses a value-creating action once enforced", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    expect(await setEnforcement(true)).toBe("");

    const err = await callAsPlayer(page, "upgrade_player_tech", [0]);
    expect(err).toContain("human_check_required");
  });

  test("leaves de-escalation and read markers open", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    expect(await setEnforcement(true)).toBe("");

    // Switching automation OFF must never need a check: a lapsed pass would otherwise
    // leave a player unable to stop their own empire.
    expect(await callAsPlayer(page, "clear_attack_automation", [1])).not.toContain(
      "human_check_required",
    );
    expect(await callAsPlayer(page, "mark_logs_seen", [])).not.toContain("human_check_required");
    expect(await callAsPlayer(page, "leave_clan", [])).not.toContain("human_check_required");
  });

  test("admits the same action once the account is attested", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    expect(await setEnforcement(true)).toBe("");

    const identity = await page.evaluate(() => (window as unknown as { __testIdentity?: string }).__testIdentity ?? "");
    expect(identity).not.toBe("");

    expect(await callAsPlayer(page, "upgrade_player_tech", [0])).toContain("human_check_required");

    expect(await attestIdentity(identity, 10 * 60 * 1000)).toBe("");
    const rows = await querySql(`SELECT * FROM human_attestation WHERE identity = x'${identity}'`);
    expect(rows.length).toBe(1);

    // The tech upgrade may still be refused for want of energy; what matters is that the
    // refusal is no longer the browser check.
    expect(await callAsPlayer(page, "upgrade_player_tech", [0])).not.toContain(
      "human_check_required",
    );
  });

  test("expires, and an expired pass reads the same as none", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    expect(await setEnforcement(true)).toBe("");

    const identity = await page.evaluate(() => (window as unknown as { __testIdentity?: string }).__testIdentity ?? "");

    // The module clamps a TTL to at least a minute, so an "expired" pass cannot be minted
    // through the reducer. Write the row directly instead, which is also the only way to
    // prove the gate reads `expires_at` rather than merely the row's existence.
    const past = (Date.now() - 60_000) * 1000;
    const res = await fetch(`http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
      body: `UPDATE human_attestation SET expires_at = ${past} WHERE identity = x'${identity}'`,
    });
    // A fresh identity has no row yet, so seed one first if the update found nothing.
    if (!res.ok) {
      expect(await attestIdentity(identity, 60_000)).toBe("");
      await fetch(`http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`, {
        method: "POST",
        headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
        body: `UPDATE human_attestation SET expires_at = ${past} WHERE identity = x'${identity}'`,
      });
    }

    expect(await callAsPlayer(page, "upgrade_player_tech", [0])).toContain("human_check_required");
  });

  test("the attest endpoint refuses to attest anyone while unconfigured", async ({ request }) => {
    // The suite runs without TURNSTILE_SECRET_KEY, so Express must answer 503 rather than
    // recording an attestation nobody proved. A 200 here would mean the gate can be opened
    // by an unauthenticated POST.
    const cfg = await request.get("/api/attest/config");
    expect(cfg.status()).toBe(503);

    const post = await request.post("/api/attest", {
      data: { identity: "ab".repeat(32), token: "anything" },
    });
    expect(post.status()).toBe(503);
  });
});
