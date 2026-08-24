import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

/**
 * The Turnstile widget across more than one solve.
 *
 * Cloudflare is never contacted. The widget is stood up as a fake with the same contract
 * as the real one: callbacks are handed over once, at `render`, and every later
 * `reset` + `execute` calls those same functions again. That detail is the whole test.
 * `solve()` used to close each callback over its own invocation's `settled` flag, so the
 * second solve's token arrived at the first solve's already-settled closure, was dropped,
 * and the second `attest()` promise never resolved. `spawnAsGuest` awaits that promise
 * between `setChecking(true)` and `setChecking(false)`, which left a player who restarted
 * parked on "Checking your browser" with no error and no way out.
 *
 * Entry alone never caught it: `startAttestation` and `spawnAsGuest` both run during the
 * connect and join the same single-flight solve. Restarting is the first thing that asks
 * for a second solve in one page session, which is why that is what players reported.
 */

const TTL_MS = 30 * 60 * 1000;

interface FakeCounters {
  renders: number;
  executes: number;
  issued: number;
}

/** Cloudflare's explicit-render API, minus Cloudflare. See the note above on `render`. */
async function installFakeTurnstile(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    type Opts = { callback: (token: string) => void };
    const widgets = new Map<string, Opts>();
    const counters = { renders: 0, executes: 0, issued: 0 };
    (window as unknown as { __fakeTurnstile: unknown }).__fakeTurnstile = counters;
    let seq = 0;
    (window as unknown as { turnstile: unknown }).turnstile = {
      render(_el: HTMLElement, opts: Opts) {
        counters.renders += 1;
        const id = `w${++seq}`;
        widgets.set(id, opts);
        return id;
      },
      // The real widget mints a token asynchronously and delivers it to the `callback` it
      // was rendered with, however many times it is executed.
      execute(id: string) {
        counters.executes += 1;
        const opts = widgets.get(id);
        if (!opts) return;
        setTimeout(() => {
          counters.issued += 1;
          opts.callback(`fake-token-${counters.issued}`);
        }, 0);
      },
      reset() {},
      remove(id: string) {
        widgets.delete(id);
      },
    };
  });
}

/**
 * `public/sw.js` has a `fetch` handler, and a request a service worker re-issues does not
 * pass through `page.route`. Without this the routes below never fire, the real
 * `/api/attest/config` answers `enabled: false` (the suite runs without
 * TURNSTILE_SECRET_KEY), and the test passes while proving nothing.
 */
test.use({ serviceWorkers: "block" });

test.describe("Browser check widget", () => {
  test("re-solves after a restart instead of parking on the check", async ({ page }) => {
    let attestPosts = 0;
    let configFetches = 0;

    // Anchored regexes rather than globs, so the two endpoints cannot answer for each
    // other: config switching the check off would leave nothing to test.
    await page.route(/\/api\/attest$/, async (route) => {
      attestPosts += 1;
      await route.fulfill({ json: { ok: true, expiresAt: Date.now() + TTL_MS } });
    });
    await page.route(/\/api\/attest\/config$/, async (route) => {
      configFetches += 1;
      await route.fulfill({ json: { enabled: true, siteKey: "fake-site-key", ttlMs: TTL_MS } });
    });
    await installFakeTurnstile(page);

    await enterGame(page, { freshIdentity: true });
    expect(configFetches, "the client never asked whether the check is on").toBeGreaterThan(0);
    expect(attestPosts, "entry should have attested exactly once").toBe(1);

    await page.locator("[title='User menu']").click();
    await page.getByRole("button", { name: "Restart" }).click();
    await page.getByLabel("I understand this cannot be undone.").check();
    await page.getByRole("button", { name: "Confirm Restart" }).click();

    // Back on the landing screen with the PLAY button, since `setScreen` clears `entering`.
    const play = page.getByTestId("play");
    await expect(play).toBeVisible({ timeout: 15000 });
    await play.click();

    const entered = await page
      .locator("canvas")
      .waitFor({ state: "visible", timeout: 20000 })
      .then(() => true)
      .catch(() => false);

    // Read before asserting, so a regression names the symptom rather than just
    // "canvas not visible": the widget is executed a second time and mints a second
    // token, and it was that token that used to go nowhere.
    const counters = await page.evaluate(
      () => (window as unknown as { __fakeTurnstile: FakeCounters }).__fakeTurnstile,
    );
    const status = (
      (await page.getByTestId("connect-status").textContent().catch(() => null)) ?? ""
    ).trim();

    expect(
      entered,
      `stuck on "${status}" after restarting: the widget was executed ${counters.executes}x and minted ${counters.issued} tokens, but only ${attestPosts} reached /api/attest`,
    ).toBe(true);
    // The respawn is gated on a solve of its own, and the token it produced has to be the
    // one the server is told about.
    expect(attestPosts, "the second solve's token never reached the server").toBe(2);
  });
});
