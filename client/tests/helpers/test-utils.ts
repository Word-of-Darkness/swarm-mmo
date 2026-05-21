import { type Page } from "@playwright/test";
import { execSync, spawn } from "child_process";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import net from "net";
import os from "os";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_EXPRESS_PORT = 8081;
const TEST_DB_NAME = "swarm-mmo-test";
const SPACETIME_BIN = resolve(os.homedir(), ".local/bin/spacetime");
const WASM_PATH = resolve(__dirname, "../../../server/spacetimedb/target/wasm32-unknown-unknown/release/server.wasm");
const SERVER_DIR = resolve(__dirname, "../../../server/spacetimedb");
const PID_FILE = resolve(__dirname, "../.e2e-pids.json");
const TEST_DATA_DIR = resolve(os.tmpdir(), "spacetimedb-e2e-test");

function waitForPort(port: number, timeout = 30000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      if (Date.now() - start > timeout) {
        reject(new Error(`Timeout waiting for port ${port}`));
        return;
      }
      const socket = net.createConnection({ port, host: "127.0.0.1" });
      socket.on("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.on("error", () => {
        socket.destroy();
        setTimeout(tryConnect, 200);
      });
    };
    tryConnect();
  });
}

/**
 * Kills the SpacetimeDB process and starts a fresh one.
 * This is more reliable than `spacetime publish -c` which hangs under load.
 */
export async function resetModuleState() {
  // Read current PIDs
  const pids = JSON.parse(fs.readFileSync(PID_FILE, "utf-8"));

  // Kill SpacetimeDB process
  try {
    process.kill(pids.spacetimedb, "SIGKILL");
  } catch {}

  // Wait for port to be free
  await new Promise((r) => setTimeout(r, 500));

  // Clean data dir
  if (fs.existsSync(TEST_DATA_DIR)) {
    fs.rmSync(TEST_DATA_DIR, { recursive: true });
  }
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true });

  // Start fresh SpacetimeDB
  const spacetimeProcess = spawn(
    SPACETIME_BIN,
    ["start", "--listen-addr", `127.0.0.1:${TEST_SPACETIMEDB_PORT}`, "--in-memory", "--data-dir", TEST_DATA_DIR],
    { stdio: "pipe", detached: true }
  );
  spacetimeProcess.unref();

  // Update PID file
  pids.spacetimedb = spacetimeProcess.pid;
  fs.writeFileSync(PID_FILE, JSON.stringify(pids));

  // Wait for SpacetimeDB to be ready
  await waitForPort(TEST_SPACETIMEDB_PORT);

  // Publish module fresh (no -c needed since it's a new instance)
  execSync(
    `${SPACETIME_BIN} publish ${TEST_DB_NAME} --server http://127.0.0.1:${TEST_SPACETIMEDB_PORT} --bin-path "${WASM_PATH}"`,
    { stdio: "pipe", timeout: 30000 }
  );

  // Wait for Express server to reconnect (it retries every 5s)
  await new Promise((r) => setTimeout(r, 6000));
}

/**
 * Enters the game as a guest player.
 * If freshIdentity is true, clears localStorage to get a new identity.
 * By default, reuses the existing token if available (fewer connections to SpacetimeDB).
 */
export async function enterGame(page: Page, { freshIdentity = false } = {}) {
  await page.goto("/");
  if (freshIdentity) {
    await page.evaluate(() => localStorage.clear());
    await page.goto("/");
  }

  // Check if app auto-connects with existing token (shows canvas directly)
  try {
    await page.locator("canvas").waitFor({ state: "visible", timeout: 10000 });
    return;
  } catch {
    // Not auto-connected, try PLAY button
  }

  const playBtn = page.getByRole("button", { name: "PLAY" });
  if (await playBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await playBtn.click();
  }

  // Wait for canvas with reasonable timeout
  try {
    await page.locator("canvas").waitFor({ state: "visible", timeout: 20000 });
  } catch {
    // Connection may have stalled — reload and retry once
    await page.reload();
    await page.waitForTimeout(1000);
    try {
      await page.locator("canvas").waitFor({ state: "visible", timeout: 10000 });
      return;
    } catch {
      // Still no canvas, click PLAY again
    }
    const retryBtn = page.getByRole("button", { name: "PLAY" });
    if (await retryBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await retryBtn.click();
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
