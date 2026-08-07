import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, getServiceToken, getToken } from "./helpers/test-utils";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";
const EXPRESS = "http://127.0.0.1:8081";
const SQL_URL = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
async function querySql(sql: string): Promise<any[]> {
  const res = await fetch(SQL_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
    body: sql,
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) && data.length > 0 && Array.isArray(data[0].rows) ? data[0].rows : [];
}

/** Writes go through the same endpoint; the owner token is what authorizes them. */
async function execSql(sql: string): Promise<boolean> {
  const res = await fetch(SQL_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
    body: sql,
  });
  return res.ok;
}

/** Calls a reducer AS THE PLAYER, using the token the browser holds. */
async function callAsPlayer(page: Page, reducer: string, args: unknown[]): Promise<string> {
  const token = await getToken(page);
  const res = await fetch(
    `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/call/${reducer}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    }
  );
  return res.ok ? "" : await res.text();
}

async function identityOf(page: Page): Promise<string> {
  return page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity ?? ""
  );
}

/** Give the signed-in guest a verified account with credits, the way a purchase would. */
async function makePayingPlayer(page: Page): Promise<string> {
  const id = await identityOf(page);
  expect(id).not.toBe("");
  await execSql(`UPDATE player SET verified = true WHERE identity = x'${id}'`);
  await execSql(`UPDATE player_private SET credits = 1000 WHERE identity = x'${id}'`);
  return id;
}

const panel = (page: Page) => page.locator(".side-panel", { hasText: "Command Center" });

async function openPanel(page: Page) {
  await page.locator("[title='Command Center']").click();
  await expect(panel(page)).toBeVisible({ timeout: 5000 });
}

/** Enter as a fresh verified player, rent the Command Center, open the builder. */
async function enterWithSubscription(page: Page): Promise<string> {
  await enterGame(page, { freshIdentity: true });
  const id = await makePayingPlayer(page);
  await openPanel(page);
  await panel(page).getByRole("button", { name: /Rent for 100 credits/ }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(panel(page).getByRole("button", { name: "Planets" })).toBeVisible({ timeout: 10000 });
  return id;
}

test.describe("Command Center", () => {
  test("is locked for a guest and names the price", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    await openPanel(page);

    await expect(panel(page)).toContainText("Verify your email");
    // The query builder must not be reachable without a subscription.
    await expect(panel(page).getByRole("button", { name: "Apply" })).toHaveCount(0);
    await expect(panel(page).getByRole("button", { name: "Planets" })).toHaveCount(0);
  });

  test("offers the rental once verified, and unlocks after buying", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    await makePayingPlayer(page);
    await openPanel(page);

    // Verified but not yet subscribed: the offer, not the builder.
    const rent = panel(page).getByRole("button", { name: /Rent for 100 credits/ });
    await expect(rent).toBeVisible({ timeout: 10000 });

    await rent.click();
    await page.getByRole("button", { name: "Confirm" }).click();

    // Now the builder is there, and the panel says how long is left.
    await expect(panel(page).getByRole("button", { name: "Planets" })).toBeVisible({ timeout: 10000 });
    await expect(panel(page)).toContainText("30 days left");
  });

  test("switching subject drops filters that do not apply to the new one", async ({ page }) => {
    await enterWithSubscription(page);

    // "level >" is planet-only; "probes >" applies to every subject.
    await panel(page).getByRole("button", { name: "Add filter" }).click();
    await panel(page).getByLabel("Choose a filter").selectOption("level_gt");
    await panel(page).getByRole("button", { name: "Add filter" }).click();
    await panel(page).getByLabel("Choose a filter").selectOption("probes_gt");
    await expect(panel(page).getByLabel("level_gt above")).toBeVisible();

    await panel(page).getByRole("button", { name: "Suns" }).click();
    await expect(panel(page).getByLabel("level_gt above")).toHaveCount(0);
    await expect(panel(page).getByLabel("probes_gt more than")).toBeVisible();
  });

  test("disables Apply on an impossible range and explains why", async ({ page }) => {
    await enterWithSubscription(page);

    await panel(page).getByRole("button", { name: "Add filter" }).click();
    await panel(page).getByLabel("Choose a filter").selectOption("probes_gt");
    await panel(page).getByRole("button", { name: "Add filter" }).click();
    await panel(page).getByLabel("Choose a filter").selectOption("probes_lt");
    // Both default to the same number, which leaves no integer between them.
    await expect(panel(page)).toContainText("No body can match that range");
    await expect(panel(page).getByRole("button", { name: "Apply" })).toBeDisabled();

    // Widen the upper bound and the query becomes runnable again.
    await panel(page).getByLabel("probes_lt fewer than").fill("5000");
    await expect(panel(page)).not.toContainText("No body can match that range");
  });

  test("applies an action to the matching planets and logs it", async ({ page }) => {
    const id = await enterWithSubscription(page);

    const owned = await querySql(`SELECT planet_id FROM planet WHERE owner_key = x'${id}'`);
    expect(owned.length).toBeGreaterThan(0);
    await expect(panel(page)).toContainText(`${owned.length} planets matched`);

    // Default action is "Set auto-upgrade", with no filters: every owned planet.
    const apply = panel(page).getByRole("button", { name: "Apply" });
    await expect(apply).toBeEnabled();
    await apply.click();

    await expect
      .poll(
        async () =>
          (await querySql(`SELECT planet_id FROM upgrade_automation WHERE owner_id = x'${id}'`)).length,
        { timeout: 15000 }
      )
      .toBe(owned.length);

    const logs = await querySql(`SELECT log_type FROM game_log WHERE player_id = x'${id}'`);
    expect(logs.length).toBeGreaterThan(0);

    // Re-running now changes nothing, and the panel says so by disabling Apply.
    await expect(panel(page)).toContainText("0 will change", { timeout: 15000 });
    await expect(apply).toBeDisabled();
  });

  test("counts an unclaimed-target action on the server before enabling Apply", async ({ page }) => {
    const id = await enterWithSubscription(page);
    const owned = await querySql(`SELECT planet_id FROM planet WHERE owner_key = x'${id}'`);
    expect(owned.length).toBeGreaterThan(0);

    // The client has no unclaimed planets subscribed, so this count can only have
    // come from the `preview_command` procedure.
    await panel(page).getByLabel("Action").selectOption("send_nearest_neutral_planet");
    await expect(panel(page)).toContainText("Checking with the server");

    const apply = panel(page).getByRole("button", { name: "Apply" });
    await expect(apply).toBeEnabled({ timeout: 15000 });
    await expect(panel(page)).not.toContainText("Checking with the server");
    await expect(panel(page)).toContainText(`${owned.length} will change`);
  });

  test("sends probes at the nearest unclaimed planet", async ({ page }) => {
    const id = await enterWithSubscription(page);

    // Give the planets enough probes that half of each garrison is a real payload.
    await execSql(`UPDATE planet SET probe_count = 1000 WHERE owner_key = x'${id}'`);

    await panel(page).getByLabel("Action").selectOption("send_nearest_neutral_planet");
    const apply = panel(page).getByRole("button", { name: "Apply" });
    await expect(apply).toBeEnabled({ timeout: 15000 });
    await apply.click();
    await page.getByRole("button", { name: "Confirm" }).click();

    await expect
      .poll(
        async () => (await querySql(`SELECT swarm_id FROM swarm WHERE owner_id = x'${id}'`)).length,
        { timeout: 20000 }
      )
      .toBeGreaterThan(0);

    // Every swarm must be aimed at a planet nobody owns — that is the whole action.
    // Compared in SQL rather than by reading an Identity column back, and both counts
    // are read together so an arrival between them cannot skew the comparison.
    const UNOWNED = "0".repeat(64);
    const [launched, atUnclaimed] = await Promise.all([
      querySql(`SELECT swarm_id FROM swarm WHERE owner_id = x'${id}'`),
      querySql(
        `SELECT s.swarm_id FROM swarm s JOIN planet p ON s.target_planet_id = p.planet_id ` +
          `WHERE s.owner_id = x'${id}' AND p.owner_key = x'${UNOWNED}'`
      ),
    ]);
    expect(atUnclaimed.length).toBeGreaterThan(0);
    expect(atUnclaimed.length).toBe(launched.length);
  });

  test("hands the matched planets to the map selection", async ({ page }) => {
    const id = await enterWithSubscription(page);

    const owned = await querySql(`SELECT planet_id FROM planet WHERE owner_key = x'${id}'`);
    await panel(page).getByRole("button", { name: "Select on map" }).click();

    // The existing selection header is what should pick them up. Match it exactly:
    // the panel's own "N planets matched" and status line would otherwise collide.
    await expect(
      page.getByText(`${owned.length} planet${owned.length === 1 ? "" : "s"} selected`, { exact: true })
    ).toBeVisible({ timeout: 5000 });
  });

  test("rejects a hand-built command from a player with no subscription", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    await makePayingPlayer(page); // verified, funded, but has NOT rented

    const err = await callAsPlayer(page, "run_command", [
      { subject: 0, filters: [], action: 0, action_value: 0, target_id: 0, target_is_sun: false },
    ]);
    expect(err).toContain("subscription");
  });

  test("rejects contradictory filters the panel would never build", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const id = await makePayingPlayer(page);
    expect(await callAsPlayer(page, "buy_command_center", [])).toBe("");
    expect(
      (await querySql(`SELECT feature_id FROM feature_subscription WHERE player_id = x'${id}'`)).length
    ).toBe(1);

    // has_upgrade_auto (16) together with no_upgrade_auto (17).
    const err = await callAsPlayer(page, "run_command", [
      {
        subject: 0,
        filters: [{ op: 16, values: [] }, { op: 17, values: [] }],
        action: 0,
        action_value: 0,
        target_id: 0,
        target_is_sun: false,
      },
    ]);
    expect(err).toContain("Contradictory filters");

    // A black-hole subject has no server-side action at all.
    const bhErr = await callAsPlayer(page, "run_command", [
      { subject: 2, filters: [], action: 0, action_value: 0, target_id: 0, target_is_sun: false },
    ]);
    expect(bhErr).toContain("does not apply");
  });

  test("wiki documents the price and the rules", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/wiki/command-center`);
    expect(res.status()).toBe(200);
    const html = await res.text();

    // Assert the rules and numbers, not the surrounding prose — pinning a phrase
    // makes this fail on an unrelated copy edit.
    expect(html).toContain("100 credits for 30 days");
    expect(html).toContain("100 &times; level&sup2;");
    expect(html).toContain("100:1");
    expect(html).toContain("canonical");

    // The hub and the sitemap must both list it.
    const hub = await request.get(`${EXPRESS}/wiki`);
    expect(await hub.text()).toContain("/wiki/command-center");
    const sitemap = await request.get(`${EXPRESS}/sitemap.xml`);
    expect(await sitemap.text()).toContain("/wiki/command-center");
  });
});
