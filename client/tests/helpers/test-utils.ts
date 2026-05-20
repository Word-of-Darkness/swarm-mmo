import { type Page } from "@playwright/test";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_EXPRESS_PORT = 8081;
const TEST_DB_NAME = "swarm-mmo-test";

/**
 * Enters the game as a guest player.
 * If freshIdentity is true, clears localStorage to get a new identity.
 * By default, reuses the existing token if available (fewer connections to SpacetimeDB).
 * Retries the PLAY click if the canvas doesn't appear (connection lag).
 */
export async function enterGame(page: Page, { freshIdentity = false } = {}) {
  await page.goto("/");
  if (freshIdentity) {
    await page.evaluate(() => localStorage.clear());
  }
  
  // Check if app auto-connects with existing token (shows canvas directly)
  try {
    await page.locator("canvas").waitFor({ state: "visible", timeout: 5000 });
    return;
  } catch {
    // Not auto-connected, try PLAY button
  }

  const playBtn = page.getByRole("button", { name: "PLAY" });
  if (await playBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await playBtn.click();
  }

  // Wait for canvas with retry
  try {
    await page.locator("canvas").waitFor({ state: "visible", timeout: 20000 });
  } catch {
    // If still on landing screen, try clicking PLAY again
    if (await playBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await playBtn.click();
    }
    await page.locator("canvas").waitFor({ state: "visible", timeout: 20000 });
  }
}

/**
 * Gets the SpacetimeDB auth token stored in the browser.
 */
export async function getToken(page: Page): Promise<string> {
  return (await page.evaluate(() => localStorage.getItem("spacetimedb_token"))) || "";
}

/**
 * Fetches a pending verification code from SpacetimeDB via the SQL HTTP API.
 * This allows us to verify the email flow without needing to read actual emails.
 */
export async function fetchPendingCode(identityHex: string): Promise<string | null> {
  const url = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: `SELECT code FROM pending_code WHERE identity_hex = '${identityHex}'`,
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0].rows) && data[0].rows.length > 0) {
    const row = data[0].rows[0];
    // Row can be an array or object
    if (Array.isArray(row)) return String(row[0]);
    return String(row.code ?? row["code"]);
  }
  return null;
}

/**
 * Makes a direct API call to the Express test server.
 */
export async function apiCall(path: string, body: object): Promise<Response> {
  return fetch(`http://127.0.0.1:${TEST_EXPRESS_PORT}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Gets the identity hex from the SpacetimeDB token by connecting temporarily.
 */
export async function getIdentityFromPage(page: Page): Promise<string> {
  return page.evaluate(() => {
    // The app stores identity in the connection
    const token = localStorage.getItem("spacetimedb_token");
    if (!token) return "";
    // Read it from the app's state if available
    return (window as unknown as { __testIdentity?: string }).__testIdentity || "";
  });
}
