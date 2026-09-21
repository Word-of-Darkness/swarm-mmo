/**
 * Push notifications: the three /api/push endpoints and the toggle in the Logs panel.
 *
 * None of this was covered. No spec referenced any push endpoint, the two
 * `*_push_subscription` reducers, or the toggle, so the whole feature — including the part
 * that decides whether an unauthenticated caller can register a device — had no test.
 *
 * `PushManager.subscribe` needs a real push service, which headless Chromium has no route
 * to, so the toggle tests replace the browser's push plumbing with a stub before the app
 * loads. That is the same trade `mockSendCode` makes for Resend: the external service is
 * faked, everything this repo owns (the fetches, the reducer call, the stored flag, the row)
 * runs for real. The endpoint tests need no stub at all and are driven over HTTP.
 *
 * The subscription rows live in a private table, so every read goes through
 * `querySqlAsOwner`; an unauthenticated read of a private table comes back as an empty
 * result that is indistinguishable from "no rows".
 */
import { test, expect, type Page } from "./helpers/base-test";
import {
  enterGame,
  resetModuleState,
  getToken,
  E2E_VAPID_PUBLIC_KEY,
} from "./helpers/test-utils";
import { col, identityOf, querySqlAsOwner } from "./helpers/db";
import { MAX_PUSH_SUBSCRIPTIONS_PER_PLAYER } from "../src/balance.generated";

const EXPRESS = "http://127.0.0.1:8081";
const STUB_ENDPOINT = "https://push.test.invalid/e2e-endpoint";

test.beforeAll(async () => { await resetModuleState(); });

async function post(path: string, body: unknown) {
  return fetch(`${EXPRESS}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Endpoints registered for `identity`, read as the owner because the table is private. */
async function endpointsFor(identity: string): Promise<string[]> {
  const rows = await querySqlAsOwner(
    `SELECT endpoint FROM push_subscription WHERE identity = x'${identity}'`,
  );
  return rows.map((r) => String(col(r, "endpoint", 0)));
}

/** A well-formed subscription payload, shaped as `PushSubscription.toJSON()` returns it. */
function subscriptionBody(endpoint = STUB_ENDPOINT) {
  return {
    endpoint,
    keys: {
      // The real sizes, and the server now requires them: RFC 8291 fixes p256dh at a
      // 65-byte P-256 point (87 base64url characters) and auth at 16 bytes (22).
      p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg",
    },
  };
}

/**
 * Replace the browser's push plumbing before any app code runs.
 *
 * `Notification.requestPermission` resolves granted, and a fake `PushManager` hands back a
 * subscription whose `toJSON()` is what the real one would produce. Everything downstream —
 * the VAPID fetch, the POST, the reducer, the stored flag — is the real implementation.
 */
async function stubPushService(page: Page, { permission = "granted" } = {}) {
  await page.addInitScript(
    ({ endpoint, perm }) => {
      const sub = {
        endpoint,
        unsubscribe: () => Promise.resolve(true),
        toJSON: () => ({
          endpoint,
          keys: {
            p256dh:
              "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
            auth: "tBHItJI5svbpez7KI4CCXg",
          },
        }),
      };
      let current: typeof sub | null = null;
      const pushManager = {
        subscribe: () => {
          current = sub;
          return Promise.resolve(sub);
        },
        getSubscription: () => Promise.resolve(current),
      };
      // `isPushSupported` checks for these three by name, so all three have to be present.
      Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        get: () => ({
          ready: Promise.resolve({ pushManager }),
          register: () => Promise.resolve({ pushManager }),
          addEventListener: () => {},
        }),
      });
      (window as unknown as { PushManager: unknown }).PushManager = function () {};
      (window as unknown as { Notification: unknown }).Notification = Object.assign(
        function () {},
        { permission: perm, requestPermission: () => Promise.resolve(perm) },
      );
    },
    { endpoint: STUB_ENDPOINT, perm: permission },
  );
}

const openLogsPanel = (page: Page) => page.getByTestId("btn-logs").click();

test.describe("Push endpoints", () => {
  test("the VAPID public key is served to the client", async () => {
    const res = await fetch(`${EXPRESS}/api/push/vapid-public-key`);
    expect(res.status).toBe(200);
    // The client feeds this straight into `applicationServerKey`, so it has to be the very
    // key the server signs with, not merely some string.
    expect((await res.json()).key).toBe(E2E_VAPID_PUBLIC_KEY);
  });

  test("subscribing without a token is refused", async () => {
    const res = await post("/api/push/subscribe", { subscription: subscriptionBody() });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/token/i);
  });

  test("a malformed subscription is refused", async ({ page }) => {
    await enterGame(page);
    const token = await getToken(page);
    const identity = await identityOf(page);

    const valid = subscriptionBody().keys;
    const bad = [
      // Missing exactly one field the server requires.
      { endpoint: STUB_ENDPOINT },
      { endpoint: STUB_ENDPOINT, keys: { auth: "a" } },
      { endpoint: STUB_ENDPOINT, keys: { p256dh: "p" } },
      { keys: { p256dh: "p", auth: "a" } },
      // Present but the wrong type, which the old truthiness check let through.
      { endpoint: 42, keys: valid },
      { endpoint: [STUB_ENDPOINT], keys: valid },
      // Not a push endpoint: no push service is plain http, and one aimed at this host's
      // own network would make the server POST into it.
      { endpoint: "http://push.test.invalid/x", keys: valid },
      { endpoint: "https://127.0.0.1/x", keys: valid },
      // Keys that are not the sizes RFC 8291 fixes.
      { endpoint: STUB_ENDPOINT, keys: { p256dh: "short", auth: valid.auth } },
      { endpoint: STUB_ENDPOINT, keys: { p256dh: valid.p256dh, auth: "short" } },
    ];
    for (const subscription of bad) {
      const res = await post("/api/push/subscribe", { token, subscription });
      expect(res.status, `accepted ${JSON.stringify(subscription)}`).toBe(400);
      expect((await res.json()).error).toMatch(/invalid push subscription/i);
    }
    expect(await endpointsFor(identity), "a malformed subscription was stored").toEqual([]);
  });

  test("a valid subscription is stored, and unsubscribing removes it", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const token = await getToken(page);
    const identity = await identityOf(page);
    expect(await endpointsFor(identity), "the device was already registered").toEqual([]);

    const res = await post("/api/push/subscribe", { token, subscription: subscriptionBody() });
    expect(res.status, await res.text()).toBe(200);
    await expect.poll(() => endpointsFor(identity), { timeout: 15000 }).toEqual([STUB_ENDPOINT]);

    const off = await post("/api/push/unsubscribe", { token, endpoint: STUB_ENDPOINT });
    expect(off.status, await off.text()).toBe(200);
    await expect.poll(() => endpointsFor(identity), { timeout: 15000 }).toEqual([]);
  });

  test("an oversized endpoint is refused and stored nowhere", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const token = await getToken(page);
    const identity = await identityOf(page);

    // The leak this cap exists for: the endpoint went into a process-lifetime cache and
    // into the table verbatim, so anything up to the 100 kB body limit was kept forever.
    const huge = "https://push.test.invalid/" + "a".repeat(2000);
    const res = await post("/api/push/subscribe", { token, subscription: subscriptionBody(huge) });
    expect(res.status).toBe(400);
    expect(await endpointsFor(identity), "an oversized endpoint was stored").toEqual([]);
  });

  test("an account cannot hold more than the device cap", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const token = await getToken(page);
    const identity = await identityOf(page);

    const all = Array.from(
      { length: MAX_PUSH_SUBSCRIPTIONS_PER_PLAYER + 2 },
      (_, i) => `https://push.test.invalid/e2e-cap-${i}`,
    );
    for (const endpoint of all) {
      expect((await post("/api/push/subscribe", { token, subscription: subscriptionBody(endpoint) })).status)
        .toBe(200);
    }

    await expect.poll(() => endpointsFor(identity), { timeout: 15000 })
      .toHaveLength(MAX_PUSH_SUBSCRIPTIONS_PER_PLAYER);
    // The policy, not merely the count: the two devices registered longest ago are the ones
    // that went, so the device the player just enabled is never the one dropped.
    expect((await endpointsFor(identity)).sort()).toEqual(all.slice(2).sort());
  });

  test("registering the same endpoint twice leaves one row", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const token = await getToken(page);
    const identity = await identityOf(page);

    // A reconnect re-registers (see `initPushIfEnabled`), so this happens routinely and must
    // not accumulate rows — every duplicate would be another copy of every notification.
    for (let i = 0; i < 3; i++) {
      expect((await post("/api/push/subscribe", { token, subscription: subscriptionBody() })).status)
        .toBe(200);
    }
    await expect.poll(() => endpointsFor(identity), { timeout: 15000 }).toEqual([STUB_ENDPOINT]);
  });

  test("two devices on one account each keep their own registration", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const token = await getToken(page);
    const identity = await identityOf(page);
    const second = "https://push.test.invalid/e2e-endpoint-2";

    expect((await post("/api/push/subscribe", { token, subscription: subscriptionBody() })).status).toBe(200);
    expect((await post("/api/push/subscribe", { token, subscription: subscriptionBody(second) })).status).toBe(200);
    await expect.poll(async () => (await endpointsFor(identity)).sort(), { timeout: 15000 })
      .toEqual([STUB_ENDPOINT, second].sort());

    // Turning one device off must not silence the other.
    expect((await post("/api/push/unsubscribe", { token, endpoint: second })).status).toBe(200);
    await expect.poll(() => endpointsFor(identity), { timeout: 15000 }).toEqual([STUB_ENDPOINT]);
  });

  test("unsubscribing without a token or an endpoint is refused", async ({ page }) => {
    await enterGame(page);
    const token = await getToken(page);

    expect((await post("/api/push/unsubscribe", { endpoint: STUB_ENDPOINT })).status).toBe(400);
    expect((await post("/api/push/unsubscribe", { token })).status).toBe(400);
  });
});

test.describe("The notifications toggle in the Logs panel", () => {
  test("turning it on registers this device and remembers the choice", async ({ page }) => {
    await stubPushService(page);
    await enterGame(page, { freshIdentity: true });
    const identity = await identityOf(page);

    await openLogsPanel(page);
    const toggle = page.getByText("Push notifications", { exact: false }).last();
    await expect(toggle).toBeVisible({ timeout: 10000 });
    await toggle.click();

    await expect
      .poll(() => endpointsFor(identity), { timeout: 20000 })
      .toEqual([STUB_ENDPOINT]);
    expect(
      await page.evaluate(() => localStorage.getItem("push_notifications_enabled")),
      "the toggle did not remember being switched on",
    ).toBe("true");
  });

  test("turning it off unregisters this device", async ({ page }) => {
    await stubPushService(page);
    await enterGame(page, { freshIdentity: true });
    const identity = await identityOf(page);

    await openLogsPanel(page);
    const toggle = page.getByText("Push notifications", { exact: false }).last();
    await toggle.click();
    await expect.poll(() => endpointsFor(identity), { timeout: 20000 }).toEqual([STUB_ENDPOINT]);

    await toggle.click();
    await expect.poll(() => endpointsFor(identity), { timeout: 20000 }).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("push_notifications_enabled"))).toBe("false");
  });

  test("a denied permission registers nothing and leaves the toggle off", async ({ page }) => {
    await stubPushService(page, { permission: "denied" });
    await enterGame(page, { freshIdentity: true });
    const identity = await identityOf(page);

    await openLogsPanel(page);
    const toggle = page.getByText("Push notifications", { exact: false }).last();
    await toggle.click();

    // `subscribeToPush` returns false before it ever reaches the network, so nothing is
    // stored and the flag must not be set — otherwise the next load would try to re-subscribe
    // on every start.
    await page.waitForTimeout(2000);
    expect(await endpointsFor(identity), "a denied permission still registered the device")
      .toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("push_notifications_enabled")))
      .not.toBe("true");
  });
});
