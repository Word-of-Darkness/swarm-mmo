import { test, expect, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";
const EXPRESS = "http://127.0.0.1:8081";

/** Throws rather than returning [] on a failed query. A missing table or a renamed column
 *  comes back as a non-2xx here, and swallowing that would make the schema checks below
 *  pass against a database that does not have the feature at all. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
async function querySql(sql: string): Promise<any[]> {
  const url = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: sql,
  });
  if (!res.ok) {
    throw new Error(`SQL failed (${res.status}) for: ${sql}\n${await res.text()}`);
  }
  const data = await res.json();
  if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0].rows)) {
    return data[0].rows;
  }
  return [];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

/** The SQL endpoint renders an Identity as `0x<hex>`, the client as bare hex. Normalise
 *  both before comparing, or every identity assertion fails on the prefix alone. */
function hex(value: unknown): string {
  return String(value).replace(/^0x/, "").toLowerCase();
}

function identityOf(page: Page): Promise<string> {
  return page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity ?? ""
  );
}

/** Open the Customize panel, which is what asks the server for an invite code. */
async function openCustomize(page: Page) {
  await page.locator("[title='Customize']").click();
  await expect(page.getByText("INVITE FRIENDS")).toBeVisible({ timeout: 10000 });
}

// What this file can and cannot reach.
//
// The payout fires from `process_referral_rewards`, a sweep that pays a referral once its
// invitee passes 1,000 total energy. Energy comes only from owned suns at 1 per sun per
// 60 s, so that is at minimum 16 h 40 min of wall clock with a sun already conquered and
// held, and this harness has no state-seeding reducer to fast-forward `total_energy`. So
// the payout rule itself (`referral_payable`), the code alphabet and the round trip
// through `sanitize_referral_code` are covered by Rust unit tests over the pure
// functions, and the 100 credits landing in a referrer's balance is not reachable here.
//
// What IS reachable, and is asserted below: the tables ship, a code is issued on demand
// and is well-formed, `?ref=` is captured and stripped, a brand-new guest arriving on an
// invite link produces exactly one unpaid referral pointing at the referrer, a returning
// player is never re-attributed, nothing pays out early, and no self-referral can exist.
test.describe("Referral links", () => {
  test("schema ships: referral tables are queryable", async () => {
    // Doubles as a smoke test. `querySql` throws on a non-2xx, so a missing table or a
    // renamed column fails here rather than silently returning no rows.
    await querySql("SELECT code, identity, created_at FROM referral_code");
    await querySql("SELECT invitee, referrer, created_at, paid FROM referral");
  });

  test("a ?ref= code is captured and stripped from the URL", async ({ page }) => {
    await page.goto("/?ref=K7QMX2");
    // The capture effect runs on mount and rewrites the URL in the same pass.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("swarm_referral_code")))
      .toBe("K7QMX2");
    expect(new URL(page.url()).search).toBe("");
  });

  test("a lowercase ?ref= code is normalised to uppercase", async ({ page }) => {
    await page.goto("/?ref=k7qmx2");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("swarm_referral_code")))
      .toBe("K7QMX2");
  });

  test("a malformed ?ref= code is ignored and play still works", async ({ page }) => {
    // "oops!!" fails `isValidReferralCode`, so nothing is stored. The point is that a
    // broken link degrades to an ordinary visit instead of blocking the spawn.
    await page.addInitScript(() => localStorage.removeItem("swarm_referral_code"));
    await page.goto("/?ref=oops!!");
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => localStorage.getItem("swarm_referral_code"))).toBeNull();

    await enterGame(page);
    await expect(page.locator("canvas")).toBeVisible();
  });

  test("a guest is issued a well-formed invite link", async ({ page }) => {
    // Not gated on a verified account: anybody may share a link, and anybody may be paid
    // for it. If this ever starts failing for a guest, the server gate came back.
    await enterGame(page, { freshIdentity: true });
    await openCustomize(page);

    const link = page.locator("input[readonly]").first();
    await expect(link).toHaveValue(/\/\?ref=[A-HJ-NP-Z2-9]{6}$/, { timeout: 10000 });

    const identity = await identityOf(page);
    const rows = await querySql(`SELECT code FROM referral_code WHERE identity = x'${identity}'`);
    expect(rows.length).toBe(1);
  });

  test("an invited guest is attributed to the referrer, unpaid", async ({ browser }) => {
    const referrerCtx = await browser.newContext();
    const inviteeCtx = await browser.newContext();
    try {
      const referrerPage = await referrerCtx.newPage();
      await enterGame(referrerPage, { freshIdentity: true });
      await openCustomize(referrerPage);
      const referrer = await identityOf(referrerPage);

      const codeRows = await querySql(
        `SELECT code FROM referral_code WHERE identity = x'${referrer}'`
      );
      expect(codeRows.length).toBe(1);
      const code = String(col(codeRows[0], "code", 0));

      // A separate context gets its own fingerprint from `enterGame`, which is what makes
      // it a brand-new account rather than a resume of the referrer's.
      const inviteePage = await inviteeCtx.newPage();
      await inviteePage.addInitScript((c) => {
        localStorage.setItem("swarm_referral_code", c as string);
      }, code);
      await enterGame(inviteePage, { freshIdentity: true });
      const invitee = await identityOf(inviteePage);
      expect(invitee).not.toBe(referrer);

      const rows = await querySql(
        `SELECT referrer, paid FROM referral WHERE invitee = x'${invitee}'`
      );
      expect(rows.length).toBe(1);
      expect(hex(col(rows[0], "referrer", 0))).toBe(hex(referrer));
      // Nothing pays out on arrival: the invitee has 0 energy and the sweep must agree.
      expect(col(rows[0], "paid", 1)).toBe(false);

      // And the referrer has not been credited. The sweep runs once a minute, so this
      // also catches a payout rule that ignores the energy bar entirely.
      const priv = await querySql(
        `SELECT credits FROM player_private WHERE identity = x'${referrer}'`
      );
      expect(Number(col(priv[0], "credits", 0))).toBe(0);

      // A returning player must not be re-attributed. Re-entering with somebody else's
      // code hits the "player already exists" branch, which never records.
      await inviteePage.evaluate(() => localStorage.setItem("swarm_referral_code", "AAAAAA"));
      await inviteePage.reload();
      await expect(inviteePage.locator("canvas")).toBeVisible({ timeout: 20000 });
      await inviteePage.waitForTimeout(1000);

      const after = await querySql(
        `SELECT referrer, paid FROM referral WHERE invitee = x'${invitee}'`
      );
      expect(after.length).toBe(1);
      expect(hex(col(after[0], "referrer", 0))).toBe(hex(referrer));
    } finally {
      await referrerCtx.close();
      await inviteeCtx.close();
    }
  });

  test("no referral is ever self-referring", async () => {
    // Invariant sweep over whatever the suite has produced by now. `referrer == invitee`
    // would let one account pay itself, and several cleanup paths could create it by
    // re-pointing a row onto its own invitee.
    const rows = await querySql("SELECT invitee FROM referral WHERE invitee = referrer");
    expect(rows.length).toBe(0);
  });

  test("the wiki documents the reward and the bar", async ({ request }) => {
    // Assert the numbers, not the phrasing: an earlier spec elsewhere pinned a sentence
    // and broke on a harmless copy edit.
    const res = await request.get(`${EXPRESS}/wiki/cosmetics`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain("100 credits");
    expect(html).toContain("1,000 total energy");
    expect(html).toContain("?ref=");
  });
});
