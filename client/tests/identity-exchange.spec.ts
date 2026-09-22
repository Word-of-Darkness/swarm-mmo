import { test, expect } from "./helpers/base-test";
import { enterGame, getToken, readIdentities, TEST_SPACETIMEDB_PORT } from "./helpers/test-utils";
import { identityFromWebsocketToken } from "../src/socketIdentity";

/**
 * Pins the claim `getIdentityFromToken` in server.ts now reads directly: the identity in the
 * short-lived JWT SpacetimeDB hands back from `/v1/identity/websocket-token` must be exactly
 * the identity the SDK itself reports as `conn.identity` for a socket opened with that same
 * long-lived token — since the server derives one from the other. Server.ts stopped opening
 * a temporary `DbConnection` per auth/checkout/push request to read `conn.identity`; this
 * test is what proves that shortcut still gets the right answer, against a real SpacetimeDB
 * instance rather than an assumption about its token format.
 */
test.describe("identity exchange", () => {
  test("the websocket-token claim matches the identity the SDK connects as", async ({ page }) => {
    await enterGame(page);
    const token = await getToken(page);
    expect(token).toBeTruthy();

    const { raw } = await readIdentities(page);
    expect(raw).toBeTruthy();

    const res = await fetch(`http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/identity/websocket-token`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.ok).toBe(true);
    const { token: shortLived } = (await res.json()) as { token: string };

    expect(identityFromWebsocketToken(shortLived)).toBe(raw.toLowerCase());
  });
});
