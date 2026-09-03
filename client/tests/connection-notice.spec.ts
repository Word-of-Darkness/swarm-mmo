import { test, expect, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

/**
 * The in-game connection banner (App.tsx, driven by useConnectionNotice).
 *
 * Forcing the outage needs two levers together, both established by sibling specs:
 * - `__spacetimeDbConn.disconnect()` closes the live socket. `resilience.spec.ts`
 *   documents why `context.setOffline()` cannot be used here: Chromium leaves an already
 *   established WebSocket open, so the client never sees a disconnect.
 * - Routing `/v1/identity/websocket-token` to a 502 holds every retry open, so the outage
 *   lasts long enough to assert against rather than racing a ~1-1.5s real reconnect. A
 *   502 is not 401/403, so `tokenRejected()` stays false and the account survives — see
 *   `token-exchange-outage.spec.ts`.
 */

function setConnectionNoticeMs(page: Page, ms: number) {
  return page.evaluate((value) => {
    (window as unknown as { __connectionNoticeMs?: number }).__connectionNoticeMs = value;
  }, ms);
}

function routeExchangeFailure(page: Page) {
  return page.route("**/v1/identity/websocket-token", (route) =>
    route.fulfill({ status: 502, contentType: "text/plain", body: "Bad Gateway" }),
  );
}

function dropConnection(page: Page) {
  return page.evaluate(() => {
    const c = (window as unknown as { __spacetimeDbConn?: { disconnect(): void } })
      .__spacetimeDbConn;
    if (!c) throw new Error("no live connection to drop");
    c.disconnect();
  });
}

test.describe("Connection notice", () => {
  test("appears while the socket is down and clears once it recovers", async ({ page }) => {
    test.setTimeout(90_000);
    await enterGame(page);
    // Short, so the test does not sit through the real 2s default hysteresis on top of
    // the outage it already has to hold open.
    await setConnectionNoticeMs(page, 200);

    await routeExchangeFailure(page);
    await dropConnection(page);

    await expect(page.getByTestId("connection-notice")).toBeVisible({ timeout: 10_000 });

    await page.unroute("**/v1/identity/websocket-token");

    // Generous: the backoff has doubled a few times during the outage (1s, 2s, 4s, ...),
    // and there is no way to shortcut it — db.ts's reconnectNow() returns early while a
    // (failing) connection attempt is still in flight.
    await expect(page.getByTestId("connection-notice")).toHaveCount(0, { timeout: 40_000 });
  });

  test("a flap shorter than the delay shows nothing", async ({ page }) => {
    await enterGame(page);
    // Long enough that the real reconnect (well under 2s for a single drop with no
    // routed failure) resolves before the delay would ever elapse.
    await setConnectionNoticeMs(page, 5000);

    await dropConnection(page);
    await page.waitForTimeout(1500);

    await expect(page.getByTestId("connection-notice")).toHaveCount(0);
  });
});
