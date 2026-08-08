import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, getServiceToken, getToken, querySql } from "./helpers/test-utils";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";

/** Mirrors of the server `QUEST_*` constants. */
const QUEST_UPGRADE_PLANET = 1;
const QUEST_REWARD_CREDITS = 10;

// The SQL endpoint returns rows as positional arrays, so every read goes through the
// column index of the SELECT that produced it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

/** A write through the same endpoint; the owner token is what authorizes it. */
async function execSql(sql: string): Promise<boolean> {
  const res = await fetch(
    `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`,
    {
      method: "POST",
      headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
      body: sql,
    }
  );
  return res.ok;
}

/** Call a reducer AS THE PLAYER, using the token the browser holds. */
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
  const hex = await page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity || ""
  );
  expect(hex, "page never resolved an identity").toBeTruthy();
  return hex;
}

/** Poll until `check` passes or the budget runs out. */
async function waitFor<T>(fn: () => Promise<T>, check: (v: T) => boolean, timeoutMs = 20000): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!check(last) && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 400));
    last = await fn();
  }
  return last;
}

test.describe("Leaderboard", () => {
  test("leaderboard shows table with player rows", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(2000);

    await page.locator("[title='Leaderboard']").click();
    await page.waitForTimeout(1000);

    // Should display table headers
    await expect(page.locator(".side-panel th").first()).toBeVisible({ timeout: 5000 });

    // At least one player row should be visible
    const rows = page.locator(".side-panel table tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 5000 });

    // Table should be rendered (pagination may not exist with few players)
    await expect(page.locator(".side-panel table")).toBeVisible();
  });
});

test.describe("Quest System", () => {
  test("a fresh account sees all three quests, and only the first one's instructions", async ({ page }) => {
    await enterGame(page);
    await page.waitForTimeout(3000);

    // A fresh spawn holds one level-1 planet and no sun, so nothing is complete yet and
    // every quest is listed. Completion comes from the server's `player_quest` table, so
    // this does not depend on which planets happen to be in the viewport.
    await expect(page.getByText("Quests", { exact: true })).toBeVisible({ timeout: 10000 });
    for (const title of ["Conquer a Planet", "Upgrade a Planet", "Conquer a Sun"]) {
      await expect(page.getByText(title, { exact: false }).first()).toBeVisible();
    }

    // Only the quest being worked on carries its description.
    await expect(page.getByText(/Drag from your planet onto a target planet/i)).toBeVisible();
    await expect(page.getByText(/Suns take superprobes/i)).toHaveCount(0);

    await expect(page.locator("canvas")).toBeVisible();
  });

  test("the quest panel survives zooming away from the player's own planets", async ({ page }) => {
    // The regression this guards: completion used to be derived from the viewport-scoped
    // planet cache, so panning or zooming out flipped quests back to incomplete and made
    // the panel reappear.
    await enterGame(page);
    await page.waitForTimeout(3000);
    await expect(page.getByText("Quests", { exact: true })).toBeVisible({ timeout: 10000 });

    const canvas = page.locator("canvas");
    await canvas.hover();
    for (let i = 0; i < 20; i++) {
      await page.mouse.wheel(0, 240);
    }
    await page.waitForTimeout(2000);

    await expect(page.getByText("Quests", { exact: true })).toBeVisible();
    await expect(page.getByText("Conquer a Planet", { exact: false }).first()).toBeVisible();
  });

  test("upgrading a planet completes its quest once and pays the reward", async ({ page }) => {
    await enterGame(page);
    const hex = await identityOf(page);

    const rows = await waitFor(
      () => querySql(`SELECT planet_id FROM planet WHERE owner_key = x'${hex}'`),
      (r) => r.length > 0
    );
    const planetId = String(col(rows[0], "planet_id", 0));

    // Level 1 -> 2 costs `upgrade_cost(1)` = 100 probes.
    expect(await execSql(`UPDATE planet SET probe_count = 500 WHERE planet_id = ${planetId}`)).toBe(true);
    expect(await callAsPlayer(page, "upgrade_planet", [Number(planetId)])).toBe("");

    const quests = await waitFor(
      () => querySql(`SELECT quest_kind FROM player_quest WHERE player_id = x'${hex}'`),
      (r) => r.length > 0
    );
    expect(quests.map((r) => Number(col(r, "quest_kind", 0)))).toContain(QUEST_UPGRADE_PLANET);

    const credits = async () =>
      querySql(`SELECT credits FROM player_private WHERE identity = x'${hex}'`);
    const paid = await waitFor(credits, (r) => r.length > 0 && Number(col(r[0], "credits", 0)) > 0);
    expect(Number(col(paid[0], "credits", 0))).toBe(QUEST_REWARD_CREDITS);

    // Upgrading again runs `evaluate_quests` a second time. The quest must not pay twice.
    expect(await execSql(`UPDATE planet SET probe_count = 5000 WHERE planet_id = ${planetId}`)).toBe(true);
    expect(await callAsPlayer(page, "upgrade_planet", [Number(planetId)])).toBe("");
    await page.waitForTimeout(1000);
    const after = await credits();
    expect(Number(col(after[0], "credits", 0))).toBe(QUEST_REWARD_CREDITS);
    const questRows = await querySql(`SELECT quest_kind FROM player_quest WHERE player_id = x'${hex}'`);
    expect(questRows.filter((r) => Number(col(r, "quest_kind", 0)) === QUEST_UPGRADE_PLANET)).toHaveLength(1);

    // And the panel reflects it without a reload.
    await expect(page.getByText("Upgrade a Planet", { exact: false }).first()).toHaveCSS(
      "text-decoration-line",
      "line-through"
    );
  });
});
